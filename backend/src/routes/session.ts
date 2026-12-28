/**
 * Signing in with a linked account (0019_linked_accounts.sql).
 *
 * Someone with a dabaran.com and a kinetic-flow.com account is one CRM person: their main
 * account. When they sign in with the other one, the website's auth callback asks here for a
 * one-time token and swaps the browser's session for the main account's, so either Google
 * account opens the same dashboard. Only an Admin-approved link (same Employee ID in Google)
 * allows this; Google has already confirmed who is signing in.
 */
import { Router } from 'express';
import { isCompanyEmail, type LinkedSessionResponse } from '@dabaran/shared';
import type { AppConfig } from '../config';
import { serviceDb } from '../google/directorySync';
import { HttpError } from '../http/errors';

export function sessionRoutes(config: AppConfig) {
  const router = Router();

  /** POST /api/session/linked-account — the main account to switch to, if this one is linked. */
  router.post('/session/linked-account', async (_req, res) => {
    const none: LinkedSessionResponse = { switchTo: null };
    if (config.demoMode || !config.supabaseServiceRoleKey) return res.json(none);

    const email = String(res.locals.userEmail ?? '').toLowerCase();
    const db = serviceDb(config);
    // (Before 0019_linked_accounts.sql the table doesn't exist: nothing is linked.)
    const { data: link } = await db
      .from('account_links')
      .select('main_email')
      .eq('linked_email', email)
      .maybeSingle();
    const main = (link as { main_email: string } | null)?.main_email;
    if (!main || !isCompanyEmail(main)) return res.json(none);

    // They may only ever have signed in with this account: give the main one a login first.
    const { data: profile } = await db
      .from('profiles')
      .select('id')
      .eq('email', main)
      .maybeSingle();
    if (!profile) {
      const created = await db.auth.admin.createUser({ email: main, email_confirm: true });
      if (created.error && !/already/i.test(created.error.message)) {
        throw new HttpError(502, `Couldn't set up ${main}: ${created.error.message}`);
      }
    }
    // A one-time sign-in token for the main account. Nothing is emailed.
    const { data, error } = await db.auth.admin.generateLink({ type: 'magiclink', email: main });
    const tokenHash = data?.properties?.hashed_token;
    if (error || !tokenHash) {
      throw new HttpError(
        502,
        `Couldn't open ${main}'s dashboard: ${error?.message ?? 'no token'}`,
      );
    }
    const body: LinkedSessionResponse = { switchTo: { mainEmail: main, tokenHash } };
    res.json(body);
  });

  return router;
}
