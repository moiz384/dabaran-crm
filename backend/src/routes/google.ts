import { Router, type Request } from 'express';
import {
  emailDomain,
  type DirectorySyncResponse,
  type GoogleCheck,
  type GoogleStatusResponse,
} from '@dabaran/shared';
import type { AppConfig } from '../config';
import { GOOGLE_SCOPES, type GoogleAuth } from '../google/auth';
import { serviceDb, syncDirectory } from '../google/directorySync';
import { repo } from '../http/auth';
import { asBody, optionalBoolean } from '../http/body';
import { HttpError } from '../http/errors';

/** Vercel puts a fresh identity token on every request to a function with OIDC turned on. */
export const vercelOidcToken = (req: Request) =>
  req.header('x-vercel-oidc-token') || process.env.VERCEL_OIDC_TOKEN;

async function googleGet<T>(url: string, token: string): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

const reason = (e: unknown) => (e instanceof Error ? e.message : 'Unknown error');

/**
 * Admin tools for the Google Workspace connection.
 * @param auth null when the Google settings aren't configured.
 */
export function googleRoutes(config: AppConfig, auth: GoogleAuth | null) {
  const router = Router();

  /**
   * GET /api/admin/google/status — tries each link in the chain, acting as the signed-in Admin:
   * Vercel identity → read the staff directory of their domain → read their own Gmail profile.
   */
  router.get('/admin/google/status', async (req, res) => {
    await repo(res).requireAdmin();
    const checks: GoogleCheck[] = [];
    const send = () => {
      const body: GoogleStatusResponse = { checks };
      res.json(body);
    };

    if (config.demoMode) {
      checks.push({
        label: 'Google Workspace',
        ok: false,
        detail: "Demo mode doesn't connect to Google.",
      });
      return send();
    }
    if (!auth) {
      checks.push({
        label: 'Server settings',
        ok: false,
        detail:
          'GOOGLE_SERVICE_ACCOUNT_EMAIL and GCP_PROJECT_NUMBER are not set on the API server.',
      });
      return send();
    }

    const oidc = vercelOidcToken(req);
    checks.push({
      label: 'Vercel identity',
      ok: Boolean(oidc),
      detail: oidc
        ? 'The backend proved who it is to Google.'
        : 'No Vercel identity token. Turn on OIDC federation for the backend project and redeploy (it only works on the live site).',
    });
    if (!oidc) return send();

    const email = String(res.locals.userEmail ?? '');
    const domain = emailDomain(email);

    try {
      const token = await auth.accessToken(oidc, email, [GOOGLE_SCOPES.directoryUsers]);
      const list = await googleGet<{ users?: unknown[]; nextPageToken?: string }>(
        `https://admin.googleapis.com/admin/directory/v1/users?domain=${encodeURIComponent(domain)}` +
          '&maxResults=500&fields=users(primaryEmail),nextPageToken',
        token,
      );
      const count = list.users?.length ?? 0;
      checks.push({
        label: `Staff directory · ${domain}`,
        ok: true,
        detail: `Read ${count}${list.nextPageToken ? '+' : ''} accounts.`,
      });
    } catch (e) {
      checks.push({ label: `Staff directory · ${domain}`, ok: false, detail: reason(e) });
    }

    try {
      const token = await auth.accessToken(oidc, email, [GOOGLE_SCOPES.gmail]);
      const profile = await googleGet<{ emailAddress: string; threadsTotal: number }>(
        'https://gmail.googleapis.com/gmail/v1/users/me/profile',
        token,
      );
      checks.push({
        label: `Gmail · ${profile.emailAddress}`,
        ok: true,
        detail: `Mailbox reachable (${profile.threadsTotal.toLocaleString('en-US')} conversations).`,
      });
    } catch (e) {
      checks.push({ label: `Gmail · ${email}`, ok: false, detail: reason(e) });
    }
    send();
  });

  /**
   * POST /api/admin/google/directory-sync — { apply: false } previews what syncing the Google
   * directory would change; { apply: true } does it. Reads as the configured directory admin
   * for each domain (GOOGLE_DIRECTORY_ADMINS), or as the signed-in Admin when none is set.
   */
  router.post('/admin/google/directory-sync', async (req, res) => {
    await repo(res).requireAdmin();
    const apply = optionalBoolean(asBody(req.body), 'apply') ?? false;
    if (config.demoMode) throw new HttpError(400, "Demo mode doesn't connect to Google");
    if (!auth) throw new HttpError(503, 'The Google connection is not configured on the server');
    const db = serviceDb(config);
    const actorEmail = String(res.locals.userEmail ?? '');
    const admins = config.googleDirectoryAdmins.length
      ? config.googleDirectoryAdmins
      : [actorEmail];

    const body: DirectorySyncResponse = { reports: [] };
    for (const directoryAdmin of admins) {
      body.reports.push(
        await syncDirectory({
          auth,
          vercelOidcToken: vercelOidcToken(req),
          directoryAdmin,
          db,
          apply,
          actorEmail,
        }),
      );
    }
    res.json(body);
  });

  return router;
}
