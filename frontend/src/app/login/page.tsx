'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import styles from '@/styles/CRM.module.css';
export default function Login() {
  const [error, setError] = useState('');
  async function google() {
    try {
      const client = createClient();
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${location.origin}/auth/callback` },
      });
      if (error) setError(error.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to sign in');
    }
  }
  return (
    <div className={styles.loginWrap}>
      <section className={styles.loginCard}>
        <div className={styles.brandLarge}>
          <span>D</span> dabaran
        </div>
        <h1>Welcome back</h1>
        <p>Sign in to your Dabaran workspace.</p>
        <button className={styles.btnPrimary} onClick={google}>
          Continue with Google
        </button>
        <button className={styles.btnSecondary} disabled title="Requires Zoho identity integration">
          Zoho sign-in · setup pending
        </button>
        <p className={styles.muted}>
          SSO access requires your organization's configured credentials. In local demo mode, open
          the home page directly.
        </p>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </section>
    </div>
  );
}
