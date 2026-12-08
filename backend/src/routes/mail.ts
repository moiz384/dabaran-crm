import { Router, type Request } from 'express';
import {
  emailDomain,
  isValidEmail,
  type MailboxesResponse,
  type MailboxSyncStatus,
  type RefreshInboxResponse,
} from '@dabaran/shared';
import type { AppConfig } from '../config';
import type { GoogleAuth } from '../google/auth';
import { serviceDb } from '../google/directorySync';
import {
  ensureStaffMailboxes,
  runMailSync,
  type MailboxRow,
  type MailSyncContext,
} from '../google/mailSync';
import { repo } from '../http/auth';
import { asBody, requiredString } from '../http/body';
import { HttpError } from '../http/errors';
import { vercelOidcToken } from './google';

/** Time budgets (functions are capped at 60 seconds, see scripts/build-vercel.mjs). */
export const BUDGET = { refresh: 12_000, adminSync: 45_000, cron: 50_000, bodies: 20_000 };

export function toStatus(b: MailboxRow): MailboxSyncStatus {
  return {
    id: b.id,
    address: b.address,
    displayName: b.display_name || b.address,
    kind: b.kind,
    status:
      b.connection_status === 'disconnected'
        ? 'disconnected'
        : b.connection_status === 'error' || b.sync_error
          ? 'error'
          : !b.import_started_at
            ? 'waiting'
            : !b.import_done_at
              ? 'importing'
              : 'up_to_date',
    importedThreads: b.imported_threads ?? 0,
    lastSyncedAt: b.last_synced_at,
    error: b.sync_error,
  };
}

/** Everything the sync needs, or null when Google or the secret key isn't set up (or demo). */
export function mailContext(
  config: AppConfig,
  auth: GoogleAuth | null,
  req: Request,
  budgetMs: number,
): MailSyncContext | null {
  if (config.demoMode || !auth || !config.supabaseServiceRoleKey) return null;
  return {
    auth,
    vercelOidcToken: vercelOidcToken(req),
    db: serviceDb(config),
    deadline: Date.now() + budgetMs,
  };
}

async function statuses(ctx: MailSyncContext): Promise<MailboxSyncStatus[]> {
  const { data, error } = await ctx.db.from('mailboxes').select('*').order('address');
  if (error) throw new Error(error.message);
  return ((data ?? []) as MailboxRow[]).map(toStatus);
}

/** Gmail mailboxes: status and import (Admins), and refreshing the inbox (everyone). */
export function mailRoutes(config: AppConfig, auth: GoogleAuth | null) {
  const router = Router();

  const adminContext = async (req: Request, res: Parameters<typeof repo>[0], budget: number) => {
    await repo(res).requireAdmin();
    const ctx = mailContext(config, auth, req, budget);
    if (!ctx)
      throw new HttpError(
        503,
        'Gmail sync needs the Google connection and SUPABASE_SERVICE_ROLE_KEY',
      );
    return ctx;
  };

  /** GET /api/admin/mailboxes */
  router.get('/admin/mailboxes', async (req, res) => {
    if (config.demoMode) {
      await repo(res).requireAdmin();
      const body: MailboxesResponse = { mailboxes: [], remaining: false };
      return res.json(body);
    }
    const ctx = await adminContext(req, res, 0);
    const body: MailboxesResponse = { mailboxes: await statuses(ctx), remaining: false };
    res.json(body);
  });

  /** POST /api/admin/mailboxes/sync — connect CRM-group mailboxes, then import/sync ~45 s. */
  router.post('/admin/mailboxes/sync', async (req, res) => {
    const ctx = await adminContext(req, res, BUDGET.adminSync);
    await ensureStaffMailboxes(ctx.db, config.googleDirectoryAdmins);
    const { remaining } = await runMailSync(ctx, { retryFailed: true });
    const body: MailboxesResponse = { mailboxes: await statuses(ctx), remaining };
    res.json(body);
  });

  /** POST /api/admin/mailboxes — add a shared address such as projects@dabaran.com. */
  router.post('/admin/mailboxes', async (req, res) => {
    const ctx = await adminContext(req, res, 0);
    const body = asBody(req.body);
    const address = requiredString(body, 'address').trim().toLowerCase();
    const displayName = requiredString(body, 'displayName').trim();
    const domains = config.googleDirectoryAdmins.map(emailDomain);
    if (!isValidEmail(address) || !domains.includes(emailDomain(address))) {
      throw new HttpError(
        400,
        `Use an address on ${domains.join(' or ') || 'a connected Workspace'}`,
      );
    }
    const { error } = await ctx.db.from('mailboxes').upsert(
      {
        provider: 'google',
        address,
        display_name: displayName || address,
        kind: 'shared',
        connection_status: 'connected',
      },
      { onConflict: 'provider,address' },
    );
    if (error) throw new Error(error.message);
    const response: MailboxesResponse = { mailboxes: await statuses(ctx), remaining: true };
    res.status(201).json(response);
  });

  /**
   * POST /api/inbox/refresh — a quick sync of the mailboxes this person can read, when they
   * open the Inbox (on Vercel Hobby the scheduled sync only runs once a day).
   */
  router.post('/inbox/refresh', async (req, res) => {
    const ctx = mailContext(config, auth, req, BUDGET.refresh);
    let remaining = false;
    if (ctx) {
      const { mailboxes } = await repo(res).loadInbox();
      const readable = mailboxes.filter(m => m.canRead && m.status !== 'disconnected');
      if (readable.length) {
        ({ remaining } = await runMailSync(ctx, { only: readable.map(m => m.id) }));
      }
    }
    const body: RefreshInboxResponse = { remaining };
    res.json(body);
  });

  return router;
}
