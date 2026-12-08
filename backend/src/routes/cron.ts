import { Router } from 'express';
import { emailDomain, type DirectorySyncResponse } from '@dabaran/shared';
import type { AppConfig } from '../config';
import type { GoogleAuth } from '../google/auth';
import { hasBeenSynced, serviceDb, syncDirectory } from '../google/directorySync';
import { HttpError } from '../http/errors';
import { vercelOidcToken } from './google';

/**
 * Scheduled jobs, called by Vercel Cron (see scripts/build-vercel.mjs). Not signed in as anyone:
 * Vercel proves the call with `Authorization: Bearer <CRON_SECRET>`.
 */
export function cronRoutes(config: AppConfig, auth: GoogleAuth | null) {
  const router = Router();

  /**
   * GET /api/cron/directory-sync — daily. Only continues domains an Admin has already synced
   * by hand from People & Roles (so the first sync is always previewed).
   */
  router.get('/cron/directory-sync', async (req, res) => {
    if (!config.cronSecret || req.header('authorization') !== `Bearer ${config.cronSecret}`) {
      throw new HttpError(401, 'Not a scheduled request');
    }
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

  return router;
}
