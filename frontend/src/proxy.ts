/**
 * Runs before every PAGE request: refreshes the Supabase login session cookie and sends
 * signed-out visitors to /login. API calls (/api/*) are excluded — they are forwarded to the
 * backend, which checks the user's token itself.
 */
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { isCompanyEmail } from '@dabaran/shared';
import { DEMO_MODE } from '@/lib/config';
export async function proxy(request: NextRequest) {
  if (DEMO_MODE) return NextResponse.next({ request });
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    if (request.nextUrl.pathname.startsWith('/login')) return NextResponse.next({ request });
    return NextResponse.redirect(new URL('/login?error=not_configured', request.url));
  }
  let response = NextResponse.next({ request });
  const client = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(items) {
          items.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          items.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );
  await client.auth.getClaims();
  const { data } = await client.auth.getUser();
  const path = request.nextUrl.pathname;
  if (path.startsWith('/login') || path.startsWith('/auth/')) return response;
  if (!data.user) {
    // Keep an email alert's ?notice= so the app can open it after sign-in.
    const login = new URL('/login', request.url);
    const notice = request.nextUrl.searchParams.get('notice');
    if (notice) login.searchParams.set('notice', notice);
    return NextResponse.redirect(login);
  }
  // A session from before sign-in was limited to company accounts: end it.
  if (!isCompanyEmail(data.user.email)) {
    await client.auth.signOut();
    const redirect = NextResponse.redirect(
      new URL('/login?error=account_not_allowed', request.url),
    );
    response.cookies.getAll().forEach(c => redirect.cookies.set(c));
    return redirect;
  }
  return response;
}
export const config = {
  matcher: ['/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg)$).*)'],
};
