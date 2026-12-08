/**
 * Google Workspace directory → staff_directory, for one domain.
 *
 * The database does the rest (0004_google_workspace_staff.sql): each row's role, job title and
 * department are copied onto the person's CRM profile, and people in no CRM group, suspended
 * or deleted in Google lose CRM access.
 *
 * Writes use the Supabase secret key (there's no signed-in user during the hourly sync).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { crmGroupEmail, emailDomain, type DirectorySyncReport } from '@dabaran/shared';
import type { AppConfig } from '../config';
import { HttpError } from '../http/errors';
import { GOOGLE_SCOPES, type GoogleAuth } from './auth';
import {
  fetchDirectoryUsers,
  fetchRoleGroups,
  planDirectorySync,
  toDirectoryRows,
  type ProfileNow,
} from './directory';

/** Database client with the secret key. Server jobs only. */
export function serviceDb(config: AppConfig): SupabaseClient {
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) {
    throw new HttpError(503, 'SUPABASE_SERVICE_ROLE_KEY is not set on the API server');
  }
  return createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

/** Whether this domain has ever been synced (the hourly sync only continues an applied one). */
export async function hasBeenSynced(db: SupabaseClient, domain: string): Promise<boolean> {
  const rows = check(
    await db.from('staff_directory').select('email').ilike('email', `%@${domain}`).limit(1),
  );
  return (rows ?? []).length > 0;
}

export async function syncDirectory(input: {
  auth: GoogleAuth;
  vercelOidcToken: string | undefined;
  /** The Google admin account to read the directory as; its domain is the one synced. */
  directoryAdmin: string;
  db: SupabaseClient;
  apply: boolean;
  /** The Admin running it by hand; they're stopped from removing their own access. */
  actorEmail?: string;
}): Promise<DirectorySyncReport> {
  const domain = emailDomain(input.directoryAdmin);
  const token = await input.auth.accessToken(input.vercelOidcToken, input.directoryAdmin, [
    GOOGLE_SCOPES.directoryUsers,
    GOOGLE_SCOPES.directoryGroups,
  ]);
  const [users, groups] = await Promise.all([
    fetchDirectoryUsers(token, domain),
    fetchRoleGroups(token, domain),
  ]);
  if (!users.length) {
    throw new Error(`Google returned no accounts for ${domain}. Nothing was changed.`);
  }
  const rows = toDirectoryRows(users, groups);

  const [directory, profiles] = await Promise.all([
    input.db.from('staff_directory').select('email').ilike('email', `%@${domain}`),
    input.db
      .from('profiles')
      .select('email, display_name, role, is_active, job_title, department')
      .ilike('email', `%@${domain}`),
  ]);
  const plan = planDirectorySync({
    domain,
    rows,
    groups,
    currentDirectoryEmails: ((check(directory) ?? []) as { email: string }[]).map(r => r.email),
    profiles: (check(profiles) ?? []) as ProfileNow[],
  });

  if (input.apply) {
    // Never leave the CRM without an Admin, and don't let the person applying lock themselves out.
    const otherAdmins = (
      (check(
        await input.db.from('profiles').select('email').eq('role', 'admin').eq('is_active', true),
      ) ?? []) as { email: string | null }[]
    ).filter(p => p.email && emailDomain(p.email) !== domain);
    if (!otherAdmins.length && !rows.some(r => r.crm_role === 'admin' && !r.suspended)) {
      throw new HttpError(
        409,
        `Add at least one person to ${crmGroupEmail('admin', domain)} first. Nothing was changed.`,
      );
    }
    const actor = input.actorEmail?.toLowerCase();
    const actorRow = rows.find(r => r.email === actor);
    if (actorRow && (actorRow.crm_role !== 'admin' || actorRow.suspended)) {
      throw new HttpError(
        409,
        `You're not in ${crmGroupEmail('admin', domain)}, so this would remove your Admin access. ` +
          'Add yourself to that group first. Nothing was changed.',
      );
    }

    // Deleted accounts first: a renamed account keeps its Google ID under a new email.
    if (plan.removed.length) {
      check(await input.db.from('staff_directory').delete().in('email', plan.removed));
    }
    const syncedAt = new Date().toISOString();
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500).map(r => ({ ...r, synced_at: syncedAt }));
      check(await input.db.from('staff_directory').upsert(chunk, { onConflict: 'email' }));
    }
  }

  return { domain, applied: input.apply, people: rows.length, ...plan };
}
