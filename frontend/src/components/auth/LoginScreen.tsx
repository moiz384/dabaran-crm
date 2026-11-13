'use client';
import { useState } from 'react';
import Image from 'next/image';
import { createClient } from '@/lib/supabase/client';
import { DEMO_MODE, ZOHO_PROVIDER_ID } from '@/lib/config';
import styles from '@/styles/Login.module.css';

/** Messages for the `?error=` codes the proxy and the auth callback redirect with. */
const ERROR_MESSAGES: Record<string, string> = {
  not_configured:
    "Sign-in isn't configured for this deployment yet. Please contact your administrator.",
  authentication_failed: "We couldn't sign you in. Please try again.",
};

type Provider = 'google' | 'zoho';

/** Shared sign-in screen for every role (Figma "00 · Shared Login"). */
export function LoginScreen({ errorCode }: { errorCode?: string }) {
  const [error, setError] = useState(
    errorCode ? (ERROR_MESSAGES[errorCode] ?? ERROR_MESSAGES.authentication_failed) : '',
  );
  const [pending, setPending] = useState<Provider | null>(null);

  /** Starts the Supabase OAuth redirect; Supabase returns to /auth/callback with a code. */
  async function signIn(provider: Provider) {
    setError('');
    if (provider === 'zoho' && !ZOHO_PROVIDER_ID) {
      setError('Zoho sign-in is not available yet. Please continue with Google.');
      return;
    }
    setPending(provider);
    try {
      const { error } = await createClient().auth.signInWithOAuth({
        provider: provider === 'google' ? 'google' : ZOHO_PROVIDER_ID!,
        options: { redirectTo: `${location.origin}/auth/callback` },
      });
      // On success the browser is already navigating away, so keep the button busy.
      if (error) throw error;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to sign in');
      setPending(null);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.photoPanel} aria-hidden="true">
        <Image
          src="/login/login-photo.jpg"
          alt=""
          fill
          priority
          sizes="(max-width: 900px) 0px, 43vw"
          className={styles.photo}
        />
      </div>

      <main className={styles.main}>
        <p className={styles.workspaceLabel}>{'dabaran  /  workspace'}</p>

        <section className={styles.panel} aria-labelledby="login-title">
          <h1 id="login-title" className={styles.title}>
            Welcome back
          </h1>
          <p className={styles.subtitle}>Sign in to your workspace</p>

          <p className={styles.sectionLabel}>WORK ACCOUNT</p>
          <button
            type="button"
            className={styles.provider}
            onClick={() => signIn('google')}
            disabled={pending !== null}
          >
            <Image
              src="/login/google-logo.png"
              alt=""
              width={25}
              height={25}
              className={styles.googleLogo}
            />
            {pending === 'google' ? 'Redirecting to Google…' : 'Continue with Google'}
          </button>

          <div className={styles.divider} role="separator">
            OR
          </div>

          <button
            type="button"
            className={styles.provider}
            onClick={() => signIn('zoho')}
            disabled={pending !== null}
          >
            <span className={styles.zohoLogo} aria-hidden="true">
              <img src="/login/zoho-top.svg" alt="" className={styles.zohoTiles} />
              <img src="/login/zoho-bottom.svg" alt="" className={styles.zohoWordmark} />
            </span>
            {pending === 'zoho' ? 'Redirecting to Zoho…' : 'Continue with Zoho'}
          </button>

          {error && (
            <p role="alert" className={styles.alert}>
              {error}
            </p>
          )}

          <p className={styles.policy}>Protected by your organization&apos;s access policy</p>
          <p className={styles.invite}>New here? Ask your administrator for an invitation.</p>

          {DEMO_MODE && (
            <a href="/" className={styles.demoLink}>
              Demo mode: open the workspace without signing in →
            </a>
          )}
        </section>

        <p className={styles.copyright}>© {new Date().getFullYear()} Dabaran</p>
      </main>
    </div>
  );
}
