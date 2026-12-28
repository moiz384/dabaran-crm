'use client';
import { useEffect, useState } from 'react';
import Image from 'next/image';
import { createClient } from '@/lib/supabase/client';
import { COMPANY_DOMAINS_TEXT } from '@dabaran/shared';
import { DEMO_MODE } from '@/lib/config';
import { rememberNoticeLink } from '@/lib/noticeLink';
import styles from '@/styles/Login.module.css';

/** Messages for the `?error=` codes the proxy and the auth callback redirect with. */
const ERROR_MESSAGES: Record<string, string> = {
  not_configured:
    "Sign-in isn't configured for this deployment yet. Please contact your administrator.",
  authentication_failed: "We couldn't sign you in. Please try again.",
  account_not_allowed: `That account can't sign in. Use your ${COMPANY_DOMAINS_TEXT} Google account.`,
  no_access: 'Your account does not have access to the CRM yet. Please ask an Admin.',
  linked_account:
    "That account is linked to your main CRM account, but we couldn't open it. Please sign in with your main account.",
};

/** Shared sign-in screen for every role (Figma "00 · Shared Login"). */
export function LoginScreen({ errorCode }: { errorCode?: string }) {
  const [error, setError] = useState(
    errorCode ? (ERROR_MESSAGES[errorCode] ?? ERROR_MESSAGES.authentication_failed) : '',
  );
  const [pending, setPending] = useState(false);
  // Came from an email alert's link while signed out: open it after sign-in.
  useEffect(() => rememberNoticeLink(window.location.search), []);

  /** Starts the Supabase OAuth redirect; Supabase returns to /auth/callback with a code. */
  async function signIn() {
    setError('');
    setPending(true);
    try {
      const { error } = await createClient().auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${location.origin}/auth/callback`,
          // Many staff have accounts on both company domains, so always let them choose.
          queryParams: { prompt: 'select_account' },
        },
      });
      // On success the browser is already navigating away, so keep the button busy.
      if (error) throw error;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to sign in');
      setPending(false);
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
            onClick={() => void signIn()}
            disabled={pending}
          >
            <Image
              src="/login/google-logo.png"
              alt=""
              width={25}
              height={25}
              className={styles.googleLogo}
            />
            {pending ? 'Redirecting to Google…' : 'Continue with Google'}
          </button>
          <p className={styles.domainHint}>Use your {COMPANY_DOMAINS_TEXT} account</p>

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
