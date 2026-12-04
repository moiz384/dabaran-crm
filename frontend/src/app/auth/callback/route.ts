/**
 * Google → Supabase → here. Swaps the one-time code for a session cookie, then opens the app.
 * Accounts outside the company Google Workspaces are signed straight out again.
 */
import { NextRequest, NextResponse } from 'next/server';
import { isCompanyEmail } from '@dabaran/shared';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const toLogin = (error: string) =>
    NextResponse.redirect(new URL(`/login?error=${error}`, origin));

  // Supabase reports a refused sign-up this way. The database refuses new accounts from
  // other domains (0004_google_workspace_staff.sql), which surfaces as "Database error …".
  const failure = searchParams.get('error_description') ?? searchParams.get('error');
  if (failure) {
    return toLogin(
      /database error/i.test(failure) ? 'account_not_allowed' : 'authentication_failed',
    );
  }

  const code = searchParams.get('code');
  if (code) {
    try {
      const supabase = await createServerSupabaseClient();
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error && data.user) {
        if (!isCompanyEmail(data.user.email)) {
          await supabase.auth.signOut();
          return toLogin('account_not_allowed');
        }
        return NextResponse.redirect(new URL('/', origin));
      }
    } catch {}
  }
  return toLogin('authentication_failed');
}
