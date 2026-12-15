import { useRef, useState, type ChangeEvent } from 'react';
import { canManageStaff, type Member } from '@dabaran/shared';
import { prepareAvatar } from '@/lib/avatarImage';
import { roleLabel } from '@/lib/selectors';
import { Avatar, Button, Card, DetailList, PageHeading } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/** Your profile (with photo) and a summary of roles. Staff are managed in People & Roles. */
export function SettingsPage({
  actor,
  onUploadAvatar,
  onRemoveAvatar,
  onEmailAlerts,
  onError,
  onViewRoles,
  onManageStaff,
}: {
  actor: Member;
  onUploadAvatar: (photo: Blob) => Promise<unknown>;
  onRemoveAvatar: () => Promise<unknown>;
  onEmailAlerts: (on: boolean) => Promise<unknown>;
  onError: (message: string) => void;
  onViewRoles: () => void;
  onManageStaff: () => void;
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
                        ? 'Not set: set it in People & Roles'
                        : 'Not set yet: ask an Admin'}
                  </span>
                ),
              ],
              ['Access', 'All company projects and budgets'],
            ]}
          />
          <EmailAlerts on={actor.emailAlerts !== false} onChange={onEmailAlerts} />
        </Card>

        <Card>
          <h2>Roles and capabilities</h2>
          <p className={styles.muted}>
            All four roles can create projects and tasks. Production-created projects require a
            Senior PM to assign the Project Manager. Admin manages staff and integrations.
          </p>
          <div className={styles.headingActions}>
            <Button secondary onClick={onViewRoles}>
              View role capabilities
            </Button>
            {isAdmin && <Button onClick={onManageStaff}>Manage staff</Button>}
          </div>
        </Card>
      </div>
    </>
  );
}

/** Your own switch for notification emails (they arrive in your Gmail inbox). */
function EmailAlerts({
  on,
  onChange,
}: {
  on: boolean;
  onChange: (on: boolean) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <div className={styles.alertSetting}>
      <div>
        <strong id="email-alerts-label">Email me my notifications</strong>
        <small>
          Tasks, projects and emails assigned to you, status changes on tasks you&apos;re part of,
          and projects needing a PM also arrive in your Gmail inbox within a few minutes, unless
          you&apos;ve already read them here.
        </small>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby="email-alerts-label"
        disabled={busy}
        className={`${styles.switch} ${on ? styles.switchOn : ''}`}
        onClick={() => {
          setBusy(true);
          void onChange(!on).finally(() => setBusy(false));
        }}
      >
        <span />
      </button>
    </div>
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
