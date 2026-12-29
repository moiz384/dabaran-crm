import { Router, type Request } from 'express';
import {
  emailDomain,
  SHARED_DRIVE_NAME,
  WORKSPACE_DOMAINS,
  type DirectorySyncResponse,
  type GoogleCheck,
  type GoogleStatusResponse,
} from '@dabaran/shared';
import type { AppConfig } from '../config';
import { GOOGLE_SCOPES, type GoogleAuth } from '../google/auth';
import { serviceDb, syncDirectory } from '../google/directorySync';
import { driveAccount, findSharedDrive } from '../google/drive';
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
   * GET /api/admin/google/status — tries each link in the chain: Vercel identity → read the staff
   * directory of every connected Workspace (as its admin in GOOGLE_DIRECTORY_ADMINS) → read the
   * signed-in Admin's own Gmail profile and one on each other Workspace. Workspaces missing from
   * GOOGLE_DIRECTORY_ADMINS are listed as not connected.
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

    const email = String(res.locals.userEmail ?? '').toLowerCase();
    // Every Workspace the CRM reads (GOOGLE_DIRECTORY_ADMINS), each as its own admin account;
    // the signed-in Admin's own when none is set.
    const admins = config.googleDirectoryAdmins.length ? config.googleDirectoryAdmins : [email];

    for (const admin of admins) {
      const domain = emailDomain(admin);
      const label = `Staff directory · ${domain}`;
      try {
        const token = await auth.accessToken(oidc, admin, [GOOGLE_SCOPES.directoryUsers]);
        const list = await googleGet<{ users?: unknown[]; nextPageToken?: string }>(
          `https://admin.googleapis.com/admin/directory/v1/users?domain=${encodeURIComponent(domain)}` +
            '&maxResults=500&fields=users(primaryEmail),nextPageToken',
          token,
        );
        const count = list.users?.length ?? 0;
        checks.push({
          label,
          ok: true,
          detail: `Read ${count}${list.nextPageToken ? '+' : ''} accounts as ${admin}.`,
        });
      } catch (e) {
        checks.push({ label, ok: false, detail: `As ${admin}: ${reason(e)}` });
      }
    }

    // A company Workspace missing from the setting: its staff aren't synced and its mail isn't read.
    const connected = new Set(admins.map(emailDomain));
    for (const w of WORKSPACE_DOMAINS) {
      if (connected.has(w.domain)) continue;
      checks.push({
        label: `Staff directory · ${w.domain}`,
        ok: false,
        detail: `Not connected: add a ${w.domain} admin account to GOOGLE_DIRECTORY_ADMINS on the API server (comma-separated), then redeploy.`,
      });
    }

    // Gmail: your own mailbox, and one mailbox on every other connected Workspace.
    const mailboxes = [email, ...admins.filter(a => emailDomain(a) !== emailDomain(email))];
    for (const address of mailboxes) {
      try {
        const token = await auth.accessToken(oidc, address, [GOOGLE_SCOPES.gmail]);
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
        checks.push({ label: `Gmail · ${address}`, ok: false, detail: reason(e) });
      }
    }

    // Task files: the "Dabaran CRM" shared drive, reached as the dabaran.com admin.
    const account = driveAccount(config.googleDirectoryAdmins);
    if (account && config.supabaseServiceRoleKey) {
      try {
        await findSharedDrive({ auth, vercelOidcToken: oidc, account, db: serviceDb(config) });
        checks.push({
          label: `Shared drive · ${SHARED_DRIVE_NAME}`,
          ok: true,
          detail: `Task files are saved here (as ${account}).`,
        });
      } catch (e) {
        checks.push({ label: `Shared drive · ${SHARED_DRIVE_NAME}`, ok: false, detail: reason(e) });
      }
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
