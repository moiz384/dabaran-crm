/**
 * Google → Supabase → here. Swaps the one-time code for a session cookie, then opens the app.
 * Accounts outside the company Google Workspaces are signed straight out again.
 *
 * Someone with two linked Google accounts (0019_linked_accounts.sql) can sign in with either:
 * with the linked one, the API gives a one-time token for their main account and the session
 * is swapped, so both open the same dashboard.
 */
import { NextRequest, NextResponse } from 'next/server';
import { isCompanyEmail, type LinkedSessionResponse } from '@dabaran/shared';
import { createServerSupabaseClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createServerSupabaseClient>>;

/**
 * Swaps a linked account's session for its main account's. False only when the account is
 * linked and the swap failed; if the API can't be asked, sign-in carries on as before.
 */
async function openMainAccount(supabase: Supabase, origin: string, accessToken: string) {
  let switchTo: LinkedSessionResponse['switchTo'];
  try {
    const res = await fetch(new URL('/api/session/linked-account', origin), {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    });
    if (!res.ok) return res.status !== 502;
    switchTo = ((await res.json()) as LinkedSessionResponse).switchTo;
  } catch {
    return true;
  }
  if (!switchTo) return true;
  await supabase.auth.signOut({ scope: 'local' });
  const { error } = await supabase.auth.verifyOtp({
    type: 'magiclink',
    token_hash: switchTo.tokenHash,
  });
  return !error;
}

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
        if (data.session && !(await openMainAccount(supabase, origin, data.session.access_token))) {
          await supabase.auth.signOut();
          return toLogin('linked_account');
        }
        return NextResponse.redirect(new URL('/', origin));
      }
    } catch {}
  }
  return toLogin('authentication_failed');
}
