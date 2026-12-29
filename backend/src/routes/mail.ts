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

/** Time budgets (functions are capped at 300 seconds, see scripts/build-vercel.mjs). */
export const BUDGET = {
  // Requests from the browser go through the website's proxy too: keep them short.
  refresh: 30_000,
  adminSync: 30_000,
  bodies: 20_000,
  send: 60_000,
  // Scheduled runs come straight from Vercel: up to ~4 of the 5 minutes between runs.
  cron: 240_000,
};

export function toStatus(b: MailboxRow, accessCount = 0): MailboxSyncStatus {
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
    accessCount: b.kind === 'shared' ? accessCount : 0,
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
  const [boxes, grants] = await Promise.all([
    ctx.db.from('mailboxes').select('*').order('address'),
    ctx.db.from('mailbox_permissions').select('mailbox_id').or('can_read.eq.true,can_send.eq.true'),
  ]);
  if (boxes.error) throw new Error(boxes.error.message);
  const counts = new Map<string, number>();
  for (const g of (grants.data ?? []) as { mailbox_id: string }[]) {
    counts.set(g.mailbox_id, (counts.get(g.mailbox_id) ?? 0) + 1);
  }
  return ((boxes.data ?? []) as MailboxRow[]).map(b => toStatus(b, counts.get(b.id)));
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
      // Demo mode imports nothing; it lists its sample mailboxes so access can be managed.
      const body: MailboxesResponse = {
        mailboxes: (await repo(res).demoMailboxes?.()) ?? [],
        remaining: false,
      };
      return res.json(body);
    }
    const ctx = await adminContext(req, res, 0);
    const body: MailboxesResponse = { mailboxes: await statuses(ctx), remaining: false };
    res.json(body);
  });

  /**
   * POST /api/admin/mailboxes/sync — imports/syncs the SHARED mailboxes for ~30 s. Personal
   * mailboxes are imported by their owners from their own Inbox, never by an Admin.
   */
  router.post('/admin/mailboxes/sync', async (req, res) => {
    const ctx = await adminContext(req, res, BUDGET.adminSync);
    const { remaining } = await runMailSync(ctx, { retryFailed: true, kinds: ['shared'] });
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
    // The Admin who adds it can read and send from it; others are given access separately.
    const { data: box } = await ctx.db
      .from('mailboxes')
      .select('id')
      .eq('address', address)
      .single();
    const { error: grant } = await ctx.db.from('mailbox_permissions').upsert(
      {
        mailbox_id: (box as { id: string }).id,
        member_id: repo(res).actorId,
        can_read: true,
        can_send: true,
      },
      { onConflict: 'mailbox_id,member_id' },
    );
    if (grant) throw new Error(grant.message);
    const response: MailboxesResponse = { mailboxes: await statuses(ctx), remaining: true };
    res.status(201).json(response);
  });

  /**
   * POST /api/inbox/refresh — called while someone has their Inbox open. Connects their own
   * mailbox (if they're in a CRM group) and their linked accounts' mailboxes, then imports or syncs their own and shared mailboxes
   * for ~30 s. The Inbox keeps calling while `remaining` is true, so a person's first import
   * happens from their own Inbox, and only for them.
   */
  router.post('/inbox/refresh', async (req, res) => {
    const ctx = mailContext(config, auth, req, BUDGET.refresh);
    const body: RefreshInboxResponse = { remaining: false, importing: false, importedThreads: 0 };
    if (ctx) {
      // Their own account's domain, and the domains of accounts linked to it (0019).
      const email = String(res.locals.userEmail ?? '').toLowerCase();
      const { data: links } = await ctx.db
        .from('account_links')
        .select('linked_email')
        .eq('main_email', email);
      const domains = new Set(
        [email, ...((links ?? []) as { linked_email: string }[]).map(l => l.linked_email)].map(
          emailDomain,
        ),
      );
      const connected = config.googleDirectoryAdmins.map(emailDomain);
      const ours = [...domains].filter(d => connected.includes(d));
      if (ours.length)
        await ensureStaffMailboxes(
          ctx.db,
          ours.map(d => `x@${d}`),
        );
      const { mailboxes } = await repo(res).loadInbox();
      const mine = mailboxes.filter(m => m.canRead && m.status !== 'disconnected').map(m => m.id);
      if (mine.length) {
        body.remaining = (await runMailSync(ctx, { only: mine })).remaining;
        const now = (await statuses(ctx)).filter(s => mine.includes(s.id));
        const importing = now.filter(s => s.status === 'waiting' || s.status === 'importing');
        body.importing = importing.length > 0;
        body.importedThreads = importing.reduce((n, s) => n + s.importedThreads, 0);
      }
    }
    res.json(body);
  });

  return router;
}
