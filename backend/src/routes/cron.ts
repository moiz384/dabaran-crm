import { Router } from 'express';
import { emailDomain, type DirectorySyncResponse } from '@dabaran/shared';
import type { AppConfig } from '../config';
import type { GoogleAuth } from '../google/auth';
import { hasBeenSynced, serviceDb, syncDirectory } from '../google/directorySync';
import { ensureStaffMailboxes, runMailSync } from '../google/mailSync';
import { deliverNotificationEmails } from '../google/notificationEmails';
import { HttpError } from '../http/errors';
import { sendDueReminders } from '../jobs/dueReminders';
import { vercelOidcToken } from './google';
import { BUDGET, mailContext } from './mail';

/**
 * Scheduled jobs, called by Vercel Cron (see scripts/build-vercel.mjs). Not signed in as anyone:
 * Vercel proves the call with `Authorization: Bearer <CRON_SECRET>`.
 */
export function cronRoutes(config: AppConfig, auth: GoogleAuth | null) {
  const router = Router();

  /**
   * GET /api/cron/directory-sync — hourly. Only continues domains an Admin has already synced
   * by hand from People & Roles (so the first sync is always previewed).
   */
  const requireCron = (authorization: string | undefined) => {
    if (!config.cronSecret || authorization !== `Bearer ${config.cronSecret}`) {
      throw new HttpError(401, 'Not a scheduled request');
    }
  };

  router.get('/cron/directory-sync', async (req, res) => {
    requireCron(req.header('authorization'));
    if (!auth || config.demoMode)
      throw new HttpError(503, 'The Google connection is not configured');
    const db = serviceDb(config);

    const body: DirectorySyncResponse = { reports: [] };
    const failures: string[] = [];
    for (const directoryAdmin of config.googleDirectoryAdmins) {
      const domain = emailDomain(directoryAdmin);
      try {
        if (!(await hasBeenSynced(db, domain))) continue;
        body.reports.push(
          await syncDirectory({
            auth,
            vercelOidcToken: vercelOidcToken(req),
            directoryAdmin,
            db,
            apply: true,
          }),
        );
      } catch (e) {
        failures.push(`${domain}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (failures.length) {
      // Logged for Vercel's function logs; the status marks the cron run as failed.
      console.error('Directory sync failed', failures);
      res.status(500).json({ error: failures.join(' · ') });
      return;
    }
    res.json(body);
  });

  /**
   * GET /api/cron/mail-sync — every 5 minutes: connects the mailboxes of people who have signed
   * in, continues first imports in the background, and brings in new mail.
   */
  router.get('/cron/mail-sync', async (req, res) => {
    requireCron(req.header('authorization'));
    const ctx = mailContext(config, auth, req, BUDGET.cron);
    if (!ctx) throw new HttpError(503, 'Gmail sync is not configured');
    await ensureStaffMailboxes(ctx.db, config.googleDirectoryAdmins);
    const { remaining } = await runMailSync(ctx);
    res.json({ remaining });
  });

  /**
   * GET /api/cron/notification-emails — every 5 minutes: one email per person, in their own
   * Gmail inbox, listing new notifications they haven't read in the CRM.
   */
  router.get('/cron/notification-emails', async (req, res) => {
    requireCron(req.header('authorization'));
    const ctx = mailContext(config, auth, req, BUDGET.cron);
    if (!ctx) throw new HttpError(503, 'The Google connection is not configured');
    res.json(await deliverNotificationEmails(ctx, config.appUrl));
  });

  /**
   * GET /api/cron/due-reminders — daily at 9:00 Pakistan time: "Due tomorrow", "Due today" and
   * "Task overdue" notifications (emailed by the job above). Safe to run again the same day.
   */
  router.get('/cron/due-reminders', async (req, res) => {
    requireCron(req.header('authorization'));
    if (config.demoMode) throw new HttpError(503, "Demo mode doesn't send reminders");
    res.json(await sendDueReminders(serviceDb(config)));
  });

  return router;
}
