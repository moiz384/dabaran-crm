import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link2, MailX, Plus, RefreshCw, Search } from 'lucide-react';
import {
  COMPANY_DOMAINS_TEXT,
  CRM_ROLE_GROUPS,
  ROLE_LABEL,
  ROLES,
  STAFF_DEPARTMENTS,
  STAFF_STATUS_LABEL,
  WORKSPACE_DOMAINS,
  type AccountLinkSuggestion,
  type DirectorySyncResponse,
  type MemberUpdate,
  type PeopleResponse,
  type Role,
  type StaffDepartment,
  type StaffRecord,
  type StaffStatus,
} from '@dabaran/shared';
import { DEMO_MODE } from '@/lib/config';
import { Avatar, Button, Card, EmptyState, Modal, PageHeading, Pill } from '@/components/ui';
import { DirectorySyncModal } from './DirectorySyncModal';
import styles from '@/styles/CRM.module.css';

const ROLE_GROUPS = CRM_ROLE_GROUPS;

/** "5 Dec · 07:00" */
const syncedAt = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};

const roleText = (role: Role | null) => (role ? ROLE_LABEL[role] : 'No CRM role');

/** Admin staff directory (Figma A03 "People & Roles"). */
export function PeoplePage({
  actorId,
  loadPeople,
  onUpdateMember,
  onMailImport,
  onLinkAccounts,
  onUnlinkAccount,
  onViewPermissions,
  onSyncDirectory,
}: {
  actorId: string;
  loadPeople: () => Promise<PeopleResponse | null>;
  onUpdateMember: (memberId: string, changes: MemberUpdate) => Promise<unknown>;
  onMailImport: (email: string, on: boolean, name: string) => Promise<unknown>;
  /** Link `linkedEmails` to the person whose main account is `mainEmail`. */
  onLinkAccounts: (mainEmail: string, linkedEmails: string[]) => Promise<boolean>;
  onUnlinkAccount: (linkedEmail: string) => Promise<boolean>;
  onViewPermissions: () => void;
  onSyncDirectory: (apply: boolean) => Promise<DirectorySyncResponse | null>;
}) {
  const [people, setPeople] = useState<StaffRecord[] | null>(null);
  const [suggestions, setSuggestions] = useState<AccountLinkSuggestion[]>([]);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('all');
  // Deactivated accounts (suspended in Google, or in no CRM group) are hidden unless asked for.
  const [status, setStatus] = useState<'current' | StaffStatus>('current');
  const [department, setDepartment] = useState('all');
  const [managing, setManaging] = useState<StaffRecord | null>(null);
  const [adding, setAdding] = useState(false);

  const reload = useCallback(async () => {
    const result = await loadPeople();
    setPeople(result?.people ?? null);
    setLastSync(result?.lastDirectorySync ?? null);
    setSuggestions(result?.linkSuggestions ?? []);
  }, [loadPeople]);
  useEffect(() => {
    void reload();
    // Load once when the page opens; Manage → Save reloads explicitly.
  }, []);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (people ?? [])
      .filter(p => !q || [p.name, p.email, p.jobTitle].some(v => v?.toLowerCase().includes(q)))
      .filter(p => role === 'all' || (p.role ?? 'none') === role)
      .filter(p => (status === 'current' ? p.status !== 'deactivated' : p.status === status))
      .filter(p => department === 'all' || (p.department ?? 'none') === department)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [people, query, role, status, department]);

  const current = (people ?? []).filter(p => p.status !== 'deactivated');
  // The departments people actually have (Google's wording for those not signed in yet).
  const departments = [
    ...new Set((people ?? []).map(p => p.department).filter((d): d is string => Boolean(d))),
  ].sort((a, b) => a.localeCompare(b));
  const deactivated = (people ?? []).length - current.length;
  const counts = [
    { label: 'Total staff', value: current.length },
    // Same people as the list: signed in or not yet, never deactivated.
    ...ROLES.map(r => ({ label: ROLE_LABEL[r], value: current.filter(p => p.role === r).length })),
  ];

  return (
    <>
      <PageHeading
        title="People & Roles"
        sub="Manage staff accounts and role assignments across Dabaran."
        action={
          <div className={styles.headingActions}>
            <Button secondary onClick={onViewPermissions}>
              View permissions
            </Button>
            {!DEMO_MODE && (
              <Button secondary onClick={() => setSyncing(true)}>
                <RefreshCw size={15} /> Sync from Google
              </Button>
            )}
            <Button onClick={() => setAdding(true)}>
              <Plus size={16} /> Add teammate
            </Button>
          </div>
        }
      />

      <Card className={styles.peopleStats}>
        {counts.map(c => (
          <div key={c.label}>
            <strong>{people ? String(c.value).padStart(2, '0') : '–'}</strong>
            <span>{c.label}</span>
          </div>
        ))}
      </Card>

      {suggestions.length > 0 && (
        <LinkSuggestions
          suggestions={suggestions}
          onLink={async (main, others) => {
            if (await onLinkAccounts(main, others)) await reload();
          }}
        />
      )}

      <div className={styles.filters}>
        <div className={styles.fieldSearch}>
          <Search size={16} />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search team members"
          />
        </div>
        <select aria-label="Filter by role" value={role} onChange={e => setRole(e.target.value)}>
          <option value="all">Role: All</option>
          {ROLES.map(r => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
          <option value="none">No CRM role</option>
        </select>
        <select
          aria-label="Filter by status"
          value={status}
          onChange={e => setStatus(e.target.value as 'current' | StaffStatus)}
        >
          <option value="current">Status: Current staff</option>
          <option value="active">{STAFF_STATUS_LABEL.active}</option>
          <option value="not_signed_in">{STAFF_STATUS_LABEL.not_signed_in}</option>
          <option value="deactivated">Deactivated accounts only</option>
        </select>
        <select
          aria-label="Filter by department"
          value={department}
          onChange={e => setDepartment(e.target.value)}
        >
          <option value="all">Department: All</option>
          {departments.map(d => (
            <option key={d}>{d}</option>
          ))}
          <option value="none">Not set</option>
        </select>
      </div>

      <Card className={styles.tableCard}>
        <div className={styles.tableTop}>
          <h2>Staff directory</h2>
          <small>Roles determine what actions users can perform.</small>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>TEAM MEMBER</th>
                <th>ROLE</th>
                <th>DEPARTMENT</th>
                <th>STATUS</th>
                <th>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(p => (
                <tr key={p.id}>
                  <td>
                    <span className={styles.staffPerson}>
                      <Avatar name={p.name} src={p.avatarUrl} size="sm" />
                      <span>
                        <strong>
                          {p.name}
                          {p.id === actorId && <small> (you)</small>}
                        </strong>
                        <small className={styles.staffMeta}>
                          {[p.jobTitle, p.email].filter(Boolean).join(' · ') || '—'}
                        </small>
                        {p.linkedAccounts.length > 0 && (
                          <small className={styles.linkedAccounts}>
                            <Link2 size={12} aria-hidden /> Also {p.linkedAccounts.join(', ')}
                          </small>
                        )}
                        {!p.mailImport && (
                          <small className={styles.mailPrivate}>
                            <MailX size={12} aria-hidden /> Gmail not imported
                          </small>
                        )}
                      </span>
                    </span>
                  </td>
                  <td>
                    <Pill kind={p.role ? ROLE_LABEL[p.role] : 'none'}>{roleText(p.role)}</Pill>
                  </td>
                  <td>{p.department ?? <span className={styles.muted}>Not set</span>}</td>
                  <td>
                    <Pill>{STAFF_STATUS_LABEL[p.status]}</Pill>
                  </td>
                  <td>
                    <button className={styles.textLink} onClick={() => setManaging(p)}>
                      Manage
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {people && !rows.length && (
          <EmptyState title="No one found" subtitle="Try a different search or filter." />
        )}
        {!people && <p className={styles.tableNote}>Loading staff…</p>}
        {people && (
          <p className={styles.tableNote}>
            Showing {rows.length} of {current.length} staff
            {status !== 'deactivated' && deactivated > 0 && (
              <>
                {' '}
                ({deactivated} deactivated account{deactivated === 1 ? '' : 's'} hidden)
              </>
            )}{' '}
            ·{' '}
            {lastSync
              ? `Last synced from Google Workspace ${syncedAt(lastSync)} (hourly)`
              : 'Not synced from Google Workspace yet'}
          </p>
        )}
      </Card>

      {managing && (
        <ManageModal
          person={managing}
          isSelf={managing.id === actorId}
          onClose={() => setManaging(null)}
          onMailImport={async on => {
            if (!managing.email) return;
            const done = await onMailImport(managing.email, on, managing.name);
            if (!done) return;
            const next = { ...managing, mailImport: on };
            setManaging(next);
            setPeople(list => list && list.map(x => (x.id === next.id ? next : x)));
          }}
          onSave={async changes => {
            await onUpdateMember(managing.id, changes);
            setManaging(null);
            await reload();
          }}
          onUnlink={async linked => {
            if (!(await onUnlinkAccount(linked))) return;
            const next = {
              ...managing,
              linkedAccounts: managing.linkedAccounts.filter(e => e !== linked),
            };
            setManaging(next);
            await reload();
          }}
        />
      )}
      {adding && <AddTeammateModal synced={Boolean(lastSync)} onClose={() => setAdding(false)} />}
      {syncing && (
        <DirectorySyncModal
          onSync={onSyncDirectory}
          onClose={() => setSyncing(false)}
          onApplied={() => {
            setSyncing(false);
            void reload();
          }}
        />
      )}
    </>
  );
}

/** Role and department for one person. Read-only when Google Workspace manages them. */
function ManageModal({
  person,
  isSelf,
  onClose,
  onSave,
  onMailImport,
  onUnlink,
}: {
  person: StaffRecord;
  isSelf: boolean;
  onClose: () => void;
  onSave: (changes: MemberUpdate) => Promise<void>;
  onMailImport: (on: boolean) => Promise<void>;
  onUnlink: (linkedEmail: string) => Promise<void>;
}) {
  const [role, setRole] = useState<Role | ''>(person.role ?? '');
  const [department, setDepartment] = useState(person.department ?? '');
  const [saving, setSaving] = useState(false);
  const notSignedIn = person.status === 'not_signed_in' || person.id.startsWith('directory:');
  const locked = person.managedByGoogle || notSignedIn;

  const changes: MemberUpdate = {};
  if (role && role !== person.role && !isSelf) changes.role = role;
  if (department !== (person.department ?? ''))
    changes.department = (department || null) as StaffDepartment | null;
  const changed = Object.keys(changes).length > 0;

  return (
    <Modal title={`Manage ${person.name}`} onClose={onClose}>
      <div className={styles.manageBody}>
        <p className={styles.muted}>
          {[person.jobTitle, person.email].filter(Boolean).join(' · ') || 'No email on file'}
        </p>
        {locked && (
          <p className={styles.noteBox}>
            {notSignedIn
              ? `${person.name} hasn't signed in yet. Their role and department come from Google Workspace.`
              : `Managed in Google Workspace. Change ${person.name}'s department in their Google profile, and their role by moving them to another CRM group (${person.role ? ROLE_GROUPS[person.role] : 'none'}).`}
          </p>
        )}
        <label className={styles.fieldLabel}>
          <span>Role</span>
          <select
            value={role}
            disabled={locked || isSelf || saving}
            title={isSelf ? "You can't change your own role" : undefined}
            onChange={e => setRole(e.target.value as Role)}
          >
            {!person.role && <option value="">No CRM role</option>}
            {ROLES.map(r => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
          {isSelf && <small className={styles.muted}>You can&apos;t change your own role.</small>}
        </label>
        <label className={styles.fieldLabel}>
          <span>Department</span>
          <select
            value={department}
            disabled={locked || saving}
            onChange={e => setDepartment(e.target.value)}
          >
            <option value="">Not set</option>
            {STAFF_DEPARTMENTS.map(d => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        {person.email && (
          <MailImportSetting person={person} disabled={saving} onChange={onMailImport} />
        )}
        {person.linkedAccounts.length > 0 && (
          <LinkedAccountsSetting person={person} disabled={saving} onUnlink={onUnlink} />
        )}
        <div className={styles.formActions}>
          <Button secondary onClick={onClose}>
            {locked ? 'Close' : 'Cancel'}
          </Button>
          {!locked && (
            <Button
              disabled={!changed || saving}
              onClick={() => {
                setSaving(true);
                void onSave(changes).finally(() => setSaving(false));
              }}
            >
              {saving ? 'Saving…' : 'Save changes'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** People are added in Google Workspace, not in the CRM. This explains how. */
function AddTeammateModal({ synced, onClose }: { synced: boolean; onClose: () => void }) {
  const origin = typeof location === 'undefined' ? '' : location.origin;
  return (
    <Modal title="Add a teammate" onClose={onClose}>
      <div className={styles.manageBody}>
        <p className={styles.muted}>
          The CRM uses your Google Workspace accounts, so there&apos;s no separate invitation.
        </p>
        <ol className={styles.steps}>
          <li>
            In <strong>Google Admin</strong>, create their account on the right domain:{' '}
            {WORKSPACE_DOMAINS.map((w, i) => (
              <span key={w.domain}>
                {i > 0 && ' or '}
                <strong>{w.domain}</strong>
              </span>
            ))}
            . Someone with an account on both? Give both accounts the same{' '}
            <strong>Employee ID</strong>; they&apos;re then suggested for linking here, so they get
            one dashboard with both mailboxes.
          </li>
          <li>
            In their Google profile, fill in <strong>Job title</strong> and{' '}
            <strong>Department</strong> (e.g. PPC, SEO, Development).
          </li>
          <li>
            Add them to one CRM group:{' '}
            {ROLES.map((r, i) => (
              <span key={r}>
                {i > 0 && ', '}
                <code>{ROLE_GROUPS[r]}@</code> ({ROLE_LABEL[r]})
              </span>
            ))}
            .
          </li>
          <li>
            They open <strong>{origin || 'the CRM'}</strong> and click{' '}
            <strong>Continue with Google</strong> with their {COMPANY_DOMAINS_TEXT} account.
          </li>
        </ol>
        <p className={styles.noteBox}>
          {synced ? (
            <>
              They appear here within the hour, or straight away with{' '}
              <strong>Sync from Google</strong>.
            </>
          ) : (
            <>
              Until the first sync from Google, new people appear here after their first sign-in as
              Production. Use <strong>Manage</strong> to set their role and department.
            </>
          )}
        </p>
        <div className={styles.formActions}>
          <Button onClick={onClose}>Got it</Button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Whether this person's Gmail is brought into the CRM. Directors' mailboxes, for example, can
 * be kept out. Saved straight away (not with "Save changes"), and works before they sign in.
 */
function MailImportSetting({
  person,
  disabled,
  onChange,
}: {
  person: StaffRecord;
  disabled: boolean;
  onChange: (on: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const on = person.mailImport;
  const toggle = () => {
    if (
      on &&
      !window.confirm(
        `Keep ${person.name}'s Gmail out of the CRM?\n\nNothing of theirs will be imported, and anything already copied in is removed from the CRM (their Gmail itself isn't touched). Conversations from their mailbox that were linked to projects are removed too, unless someone else's mailbox also has them.`,
      )
    ) {
      return;
    }
    setBusy(true);
    void onChange(!on).finally(() => setBusy(false));
  };
  return (
    <div className={styles.alertSetting}>
      <div>
        <strong id="mail-import-label">Bring their Gmail into the CRM</strong>
        <small>
          {on
            ? 'Their own mailbox is imported when they sign in, so they can read and reply from the CRM Inbox.'
            : "Kept out: nothing from their mailbox is read or imported. They still see conversations they're on in colleagues' mailboxes, project emails, shared mailboxes they're given and conversations assigned to them, and still get notification emails."}
        </small>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby="mail-import-label"
        disabled={disabled || busy}
        className={`${styles.switch} ${on ? styles.switchOn : ''}`}
        onClick={toggle}
      >
        <span />
      </button>
    </div>
  );
}

/**
 * Accounts with the same Employee ID in Google Admin, probably one person. An Admin picks the
 * main account and links them once; Employee IDs alone never link anything.
 */
function LinkSuggestions({
  suggestions,
  onLink,
}: {
  suggestions: AccountLinkSuggestion[];
  onLink: (mainEmail: string, linkedEmails: string[]) => Promise<void>;
}) {
  return (
    <Card className={styles.linkSuggest}>
      <div className={styles.linkSuggestHead}>
        <Link2 size={18} aria-hidden />
        <div>
          <h2>Same person, more than one account?</h2>
          <p>
            These accounts have the same Employee ID in Google Admin. Link them to give the person
            one dashboard, with every mailbox in their Inbox and either account able to sign in. If
            they aren&apos;t the same person, give them different Employee IDs in Google Admin.
          </p>
        </div>
      </div>
      {suggestions.map(s => (
        <LinkSuggestionRow key={s.employeeId} suggestion={s} onLink={onLink} />
      ))}
    </Card>
  );
}

function LinkSuggestionRow({
  suggestion,
  onLink,
}: {
  suggestion: AccountLinkSuggestion;
  onLink: (mainEmail: string, linkedEmails: string[]) => Promise<void>;
}) {
  const [main, setMain] = useState(suggestion.suggestedMain);
  const [busy, setBusy] = useState(false);
  const others = suggestion.accounts.filter(a => a.email !== main).map(a => a.email);
  const link = () => {
    if (
      !window.confirm(
        `Link ${others.join(', ')} to ${main}?\n\nThey become one person in the CRM: ${main} keeps the role, tasks and notifications, the other account's Gmail comes into their Inbox, and signing in with either account opens the same dashboard. You can unlink them later in Manage.`,
      )
    ) {
      return;
    }
    setBusy(true);
    void onLink(main, others).finally(() => setBusy(false));
  };
  return (
    <div className={styles.linkSuggestRow}>
      <fieldset>
        <legend>
          Employee ID <strong>{suggestion.employeeId}</strong> · choose the main account
        </legend>
        {suggestion.accounts.map(a => (
          <label key={a.email}>
            <input
              type="radio"
              name={`main-${suggestion.employeeId}`}
              checked={main === a.email}
              disabled={busy}
              onChange={() => setMain(a.email)}
            />
            <span>
              <strong>{a.email}</strong>
              <small>
                {a.name} · {roleText(a.role)} · {STAFF_STATUS_LABEL[a.status]}
              </small>
            </span>
          </label>
        ))}
      </fieldset>
      <Button disabled={busy} onClick={link}>
        {busy ? 'Linking…' : 'Link accounts'}
      </Button>
    </div>
  );
}

/** The person's other accounts, with Unlink. */
function LinkedAccountsSetting({
  person,
  disabled,
  onUnlink,
}: {
  person: StaffRecord;
  disabled: boolean;
  onUnlink: (linkedEmail: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState('');
  const unlink = (email: string) => {
    if (
      !window.confirm(
        `Unlink ${email} from ${person.name}?\n\nIts Gmail leaves ${person.name}'s Inbox (nothing changes in Gmail itself), and signing in with it no longer opens ${person.name}'s dashboard. Google then decides that account's access on its own.`,
      )
    ) {
      return;
    }
    setBusy(email);
    void onUnlink(email).finally(() => setBusy(''));
  };
  return (
    <div className={styles.alertSetting}>
      <div>
        <strong>Linked accounts</strong>
        <small>
          Same person. Their Gmail is in {person.name}&apos;s Inbox, and signing in with them opens
          this dashboard.
        </small>
        <ul className={styles.linkedList}>
          {person.linkedAccounts.map(email => (
            <li key={email}>
              <Link2 size={13} aria-hidden /> {email}
              <button
                type="button"
                className={styles.textLink}
                disabled={disabled || Boolean(busy)}
                onClick={() => unlink(email)}
              >
                {busy === email ? 'Unlinking…' : 'Unlink'}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
