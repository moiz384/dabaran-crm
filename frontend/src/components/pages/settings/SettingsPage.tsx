import { useRef, useState, type ChangeEvent } from 'react';
import {
  canManageStaff,
  ROLE_LABEL,
  ROLES,
  STAFF_DEPARTMENTS,
  type CRMState,
  type Member,
  type MemberUpdate,
  type Role,
  type StaffDepartment,
} from '@dabaran/shared';
import { prepareAvatar } from '@/lib/avatarImage';
import { roleLabel } from '@/lib/selectors';
import { Avatar, Button, Card, DetailList, PageHeading } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/** Profile (with photo) and role summary. Admins also manage every staff member's role and department. */
export function SettingsPage({
  state,
  actor,
  onUploadAvatar,
  onRemoveAvatar,
  onUpdateMember,
  onError,
}: {
  state: CRMState;
  actor: Member;
  onUploadAvatar: (photo: Blob) => Promise<unknown>;
  onRemoveAvatar: () => Promise<unknown>;
  onUpdateMember: (memberId: string, changes: MemberUpdate) => Promise<unknown>;
  onError: (message: string) => void;
}) {
  const isAdmin = canManageStaff(actor.role);
  return (
    <>
      <PageHeading title="Workspace settings" sub="Your role and workspace status." />
      <div className={styles.dashboardColumns}>
        <Card>
          <h2>My profile</h2>
          <ProfilePhoto
            actor={actor}
            onUpload={onUploadAvatar}
            onRemove={onRemoveAvatar}
            onError={onError}
          />
          <DetailList
            items={[
              ['Name', actor.name],
              ...(actor.email ? [['Email', actor.email] as [string, string]] : []),
              ...(actor.jobTitle ? [['Job title', actor.jobTitle] as [string, string]] : []),
              ['Role', roleLabel(actor)],
              [
                'Department',
                actor.department || (
                  <span className={styles.muted}>
                    {actor.managedByGoogle
                      ? 'Not set in Google Workspace'
                      : isAdmin
                        ? 'Not set: choose it under Staff below'
                        : 'Not set yet: ask an Admin'}
                  </span>
                ),
              ],
              ['Access', 'All company projects and budgets'],
            ]}
          />
        </Card>

        <Card>
          <h2>Roles and capabilities</h2>
          <p className={styles.muted}>
            All four roles can create projects and tasks. Production-created projects require a
            Senior PM to assign the Project Manager. Admin manages staff and integrations.
          </p>
        </Card>
      </div>

      {isAdmin && (
        <div className={styles.staffSection}>
          <StaffCard members={state.members} actorId={actor.id} onUpdateMember={onUpdateMember} />
        </div>
      )}
    </>
  );
}

/** Admin-only list of everyone with their role and department. Changes save immediately. */
function StaffCard({
  members,
  actorId,
  onUpdateMember,
}: {
  members: Member[];
  actorId: string;
  onUpdateMember: (memberId: string, changes: MemberUpdate) => Promise<unknown>;
}) {
  const [savingId, setSavingId] = useState<string | null>(null);
  const sorted = [...members].sort((a, b) => a.name.localeCompare(b.name));

  async function save(memberId: string, changes: MemberUpdate) {
    setSavingId(memberId);
    try {
      await onUpdateMember(memberId, changes);
    } finally {
      setSavingId(null);
    }
  }

  return (
    <Card>
      <h2>Staff</h2>
      <p className={styles.muted}>
        Set each person&apos;s role and department. New people appear here after their first
        sign-in, as Production. You can&apos;t change your own role. People marked{' '}
        <em>Google Workspace</em> are managed in Google Admin instead.
      </p>
      <div className={styles.staffTable} role="table" aria-label="Staff">
        <div className={styles.staffHead} role="row">
          <span role="columnheader">Person</span>
          <span role="columnheader">Role</span>
          <span role="columnheader">Department</span>
        </div>
        {sorted.map(m => {
          const isSelf = m.id === actorId;
          const busy = savingId === m.id;
          const fromGoogle = m.managedByGoogle === true;
          const googleHint = fromGoogle ? 'Managed in Google Workspace' : undefined;
          return (
            <div key={m.id} className={styles.staffRow} role="row">
              <span className={styles.staffPerson} role="cell">
                <Avatar name={m.name} src={m.avatarUrl} size="sm" />
                <span>
                  <strong>
                    {m.name}
                    {isSelf && <small> (you)</small>}
                  </strong>
                  {(m.jobTitle || m.email) && (
                    <small className={styles.staffMeta}>
                      {[m.jobTitle, m.email].filter(Boolean).join(' · ')}
                    </small>
                  )}
                  {fromGoogle && <small className={styles.staffMeta}>Google Workspace</small>}
                </span>
              </span>
              <span role="cell">
                <select
                  aria-label={`Role for ${m.name}`}
                  value={m.role}
                  disabled={isSelf || busy || fromGoogle}
                  title={googleHint ?? (isSelf ? "You can't change your own role" : undefined)}
                  onChange={e => void save(m.id, { role: e.target.value as Role })}
                >
                  {ROLES.map(r => (
                    <option key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
              </span>
              <span role="cell">
                <select
                  aria-label={`Department for ${m.name}`}
                  value={m.department ?? ''}
                  disabled={busy || fromGoogle}
                  title={googleHint}
                  onChange={e =>
                    void save(m.id, {
                      department: (e.target.value || null) as StaffDepartment | null,
                    })
                  }
                >
                  <option value="">Not set</option>
                  {STAFF_DEPARTMENTS.map(d => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/** Photo preview with upload / change / remove. The photo is shown to the whole team. */
function ProfilePhoto({
  actor,
  onUpload,
  onRemove,
  onError,
}: {
  actor: Member;
  onUpload: (photo: Blob) => Promise<unknown>;
  onRemove: () => Promise<unknown>;
  onError: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow picking the same file again later
    if (!file) return;
    setBusy('upload');
    try {
      await onUpload(await prepareAvatar(file));
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not upload the photo');
    } finally {
      setBusy(null);
    }
  }

  async function handleRemove() {
    setBusy('remove');
    try {
      await onRemove();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={styles.profilePhoto}>
      <Avatar name={actor.name} src={actor.avatarUrl} size="xl" />
      <div>
        <strong>Profile photo</strong>
        <small>Shown next to your name across the workspace.</small>
        <div className={styles.profilePhotoActions}>
          <Button onClick={() => input.current?.click()} disabled={busy !== null}>
            {busy === 'upload' ? 'Uploading…' : actor.avatarUrl ? 'Change photo' : 'Upload photo'}
          </Button>
          {actor.avatarUrl && (
            <Button secondary onClick={handleRemove} disabled={busy !== null}>
              {busy === 'remove' ? 'Removing…' : 'Remove'}
            </Button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={handleFile}
        />
      </div>
    </div>
  );
}
