/**
 * Reading one Workspace's staff directory and CRM groups from Google, and working out what a
 * sync would change. Writing is done by directorySync.ts; this file has no database access.
 */
import {
  crmGroupEmail,
  ROLE_LABEL,
  ROLES,
  type DirectorySyncChange,
  type Role,
} from '@dabaran/shared';

/** One Google account, as the CRM stores it (staff_directory row). */
export interface DirectoryRow {
  email: string;
  google_user_id: string;
  full_name: string;
  job_title: string | null;
  department: string | null;
  employee_id: string | null;
  crm_role: Role | null;
  suspended: boolean;
}

/** What the CRM has for someone today (profiles row). */
export interface ProfileNow {
  email: string;
  display_name: string;
  role: Role;
  is_active: boolean;
  job_title: string | null;
  department: string | null;
}

interface GoogleUser {
  id: string;
  primaryEmail: string;
  name?: { fullName?: string };
  suspended?: boolean;
  archived?: boolean;
  organizations?: { title?: string; department?: string; primary?: boolean }[];
  externalIds?: { type?: string; value?: string }[];
}

type Fetch = typeof fetch;

async function googleJson<T>(fetchImpl: Fetch, url: string, token: string): Promise<T | null> {
  const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return null;
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(`Google: ${body?.error?.message || `HTTP ${res.status}`}`);
  }
  return (await res.json()) as T;
}

/** Every account in the domain (all pages). */
export async function fetchDirectoryUsers(
  token: string,
  domain: string,
  fetchImpl: Fetch = fetch,
): Promise<GoogleUser[]> {
  const users: GoogleUser[] = [];
  let page: string | undefined;
  do {
    const url =
      'https://admin.googleapis.com/admin/directory/v1/users' +
      `?domain=${encodeURIComponent(domain)}&maxResults=500&projection=full` +
      '&fields=users(id,primaryEmail,name/fullName,suspended,archived,organizations,externalIds),nextPageToken' +
      (page ? `&pageToken=${encodeURIComponent(page)}` : '');
    const body = await googleJson<{ users?: GoogleUser[]; nextPageToken?: string }>(
      fetchImpl,
      url,
      token,
    );
    users.push(...(body?.users ?? []));
    page = body?.nextPageToken;
  } while (page);
  return users;
}

/**
 * Active members' emails (including members of nested groups), or null when the group
 * doesn't exist.
 */
export async function fetchGroupMembers(
  token: string,
  groupEmail: string,
  fetchImpl: Fetch = fetch,
): Promise<Set<string> | null> {
  const members = new Set<string>();
  let page: string | undefined;
  do {
    const url =
      `https://admin.googleapis.com/admin/directory/v1/groups/${encodeURIComponent(groupEmail)}/members` +
      '?maxResults=200&includeDerivedMembership=true&fields=members(email,type,status),nextPageToken' +
      (page ? `&pageToken=${encodeURIComponent(page)}` : '');
    const body = await googleJson<{
      members?: { email?: string; type?: string; status?: string }[];
      nextPageToken?: string;
    }>(fetchImpl, url, token);
    if (body === null) return null;
    for (const m of body.members ?? []) {
      if (m.type === 'USER' && m.email && (m.status ?? 'ACTIVE') === 'ACTIVE') {
        members.add(m.email.toLowerCase());
      }
    }
    page = body.nextPageToken;
  } while (page);
  return members;
}

/** Every CRM group's members, keyed by role (null = the group doesn't exist). */
export async function fetchRoleGroups(token: string, domain: string, fetchImpl: Fetch = fetch) {
  const entries = await Promise.all(
    ROLES.map(
      async role =>
        [role, await fetchGroupMembers(token, crmGroupEmail(role, domain), fetchImpl)] as const,
    ),
  );
  return Object.fromEntries(entries) as Record<Role, Set<string> | null>;
}

/** Highest role first, so someone in two groups gets the stronger one. */
const ROLE_ORDER: Role[] = ['admin', 'senior_pm', 'pm', 'production'];

const clean = (s: string | undefined) => s?.trim() || null;

/** Google's accounts + group membership → staff_directory rows. */
export function toDirectoryRows(
  users: GoogleUser[],
  groups: Record<Role, Set<string> | null>,
): DirectoryRow[] {
  return users.map(u => {
    const email = u.primaryEmail.toLowerCase();
    const org = u.organizations?.find(o => o.primary) ?? u.organizations?.[0];
    return {
      email,
      google_user_id: u.id,
      full_name: u.name?.fullName?.trim() || email,
      job_title: clean(org?.title),
      department: clean(org?.department),
      // Admin console's "Employee ID" is stored as an external ID of type "organization".
      employee_id: clean(u.externalIds?.find(x => x.type === 'organization')?.value),
      crm_role: ROLE_ORDER.find(r => groups[r]?.has(email)) ?? null,
      suspended: u.suspended === true || u.archived === true,
    };
  });
}

export interface SyncPlan {
  changes: DirectorySyncChange[];
  /** Emails in the CRM's copy that Google no longer has. */
  removed: string[];
  roles: Record<Role, number>;
  noRole: number;
  withoutRole: { email: string; name: string }[];
  suspended: number;
  missingGroups: string[];
}

/** Same rule as public.match_staff_department (0004). */
const CRM_DEPARTMENTS = [
  'Management',
  'PPC',
  'Email Marketing',
  'UI/UX Design',
  'Development',
  'SEO',
  'Content',
  'Video / Motion Design',
  'Other',
];
export const matchDepartment = (d: string | null) =>
  !d?.trim()
    ? null
    : (CRM_DEPARTMENTS.find(x => x.toLowerCase() === d.trim().toLowerCase()) ?? 'Other');

const roleName = (r: Role | null) => (r ? ROLE_LABEL[r] : 'No CRM role');

/** What applying `rows` would change for the people the CRM already knows. */
export function planDirectorySync(input: {
  domain: string;
  rows: DirectoryRow[];
  groups: Record<Role, Set<string> | null>;
  currentDirectoryEmails: string[];
  profiles: ProfileNow[];
}): SyncPlan {
  const profiles = new Map(input.profiles.map(p => [p.email.toLowerCase(), p]));
  const changes: DirectorySyncChange[] = [];
  const roles = Object.fromEntries(ROLES.map(r => [r, 0])) as Record<Role, number>;
  const withoutRole: { email: string; name: string }[] = [];
  let suspended = 0;

  for (const row of input.rows) {
    const active = row.crm_role !== null && !row.suspended;
    if (row.suspended) suspended++;
    else if (row.crm_role) roles[row.crm_role]++;
    else withoutRole.push({ email: row.email, name: row.full_name });

    const now = profiles.get(row.email);
    // The database keeps someone's old role when they leave every group; only access changes.
    const after = { role: row.crm_role ?? now?.role ?? null, active };
    const details: string[] = [];
    if (now) {
      const department = matchDepartment(row.department);
      if ((now.job_title ?? null) !== row.job_title) {
        details.push(`Job title: ${now.job_title || '–'} → ${row.job_title || '–'}`);
      }
      if ((now.department ?? null) !== department) {
        details.push(`Department: ${now.department || '–'} → ${department || '–'}`);
      }
      if (now.role === after.role && now.is_active === active && !details.length) continue;
      changes.push({
        email: row.email,
        name: row.full_name,
        before: { role: now.role, active: now.is_active },
        after,
        details,
      });
    } else if (active) {
      changes.push({
        email: row.email,
        name: row.full_name,
        before: null,
        after,
        details: [`Will join as ${roleName(row.crm_role)} at first sign-in`],
      });
    }
  }

  const inGoogle = new Set(input.rows.map(r => r.email));
  return {
    changes,
    removed: input.currentDirectoryEmails.filter(e => !inGoogle.has(e)),
    roles,
    noRole: withoutRole.length,
    withoutRole: withoutRole.sort((a, b) => a.name.localeCompare(b.name)),
    suspended,
    missingGroups: ROLES.filter(r => input.groups[r] === null).map(r =>
      crmGroupEmail(r, input.domain),
    ),
  };
}
