import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  CRM_ROLE_GROUPS,
  ROLE_LABEL,
  ROLES,
  type DirectorySyncChange,
  type DirectorySyncResponse,
  type Role,
} from '@dabaran/shared';
import { Button, Modal } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

const access = (s: { role: Role | null; active: boolean } | null) =>
  !s ? 'Not signed in yet' : !s.active ? 'No access' : s.role ? ROLE_LABEL[s.role] : 'No CRM role';

/**
 * Sync from Google: first a preview of what would change, then Apply.
 * Nothing changes until Apply is clicked.
 */
export function DirectorySyncModal({
  onSync,
  onClose,
  onApplied,
}: {
  onSync: (apply: boolean) => Promise<DirectorySyncResponse | null>;
  onClose: () => void;
  onApplied: () => void;
}) {
  const [preview, setPreview] = useState<DirectorySyncResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    void onSync(false).then(r => (r ? setPreview(r) : setFailed(true)));
    // Preview once when the window opens.
  }, []);

  const apply = async () => {
    setApplying(true);
    const done = await onSync(true);
    setApplying(false);
    if (done) onApplied();
  };

  const losing = (preview?.reports ?? []).flatMap(r => [
    ...r.changes.filter(c => c.before?.active && !c.after.active),
  ]);

  return (
    <Modal title="Sync staff from Google Workspace" onClose={onClose} wide>
      <div className={styles.manageBody}>
        <p className={styles.muted}>
          Roles come from the CRM groups ({ROLES.map(r => `${CRM_ROLE_GROUPS[r]}@`).join(', ')});
          job title and department from each person&apos;s Google profile. Nothing changes until you
          click Apply. After that the sync runs by itself once a day.
        </p>

        {!preview && !failed && <p className={styles.tableNote}>Reading Google Workspace…</p>}
        {failed && (
          <p className={styles.formError}>
            Couldn&apos;t read Google Workspace. The reason is shown at the top of the page.
          </p>
        )}

        {preview?.reports.map(r => (
          <section key={r.domain} className={styles.syncDomain}>
            <h3>{r.domain}</h3>
            <div className={styles.syncCounts}>
              <span>
                <strong>{r.people}</strong> accounts
              </span>
              {ROLES.map(role => (
                <span key={role}>
                  <strong>{r.roles[role]}</strong> {ROLE_LABEL[role]}
                </span>
              ))}
              <span>
                <strong>{r.noRole}</strong> no CRM role
              </span>
              <span>
                <strong>{r.suspended}</strong> suspended
              </span>
            </div>

            {r.missingGroups.length > 0 && (
              <p className={styles.warnBox}>
                <AlertTriangle size={15} />
                <span>
                  These groups don&apos;t exist yet: {r.missingGroups.join(', ')}. Create them in
                  Google Admin → Directory → Groups.
                </span>
              </p>
            )}

            {r.changes.length > 0 ? (
              <div className={styles.tableScroll}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>PERSON</th>
                      <th>NOW</th>
                      <th>AFTER SYNC</th>
                      <th>ALSO</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.changes.map((c: DirectorySyncChange) => (
                      <tr key={c.email}>
                        <td>
                          <strong>{c.name}</strong>
                          <small>{c.email}</small>
                        </td>
                        <td>{access(c.before)}</td>
                        <td className={c.before?.active && !c.after.active ? styles.error : ''}>
                          {access(c.after)}
                        </td>
                        <td>{c.details.join(' · ') || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className={styles.muted}>No changes for people who use the CRM.</p>
            )}

            {r.withoutRole.length > 0 && (
              <details className={styles.syncList}>
                <summary>
                  {r.withoutRole.length} account{r.withoutRole.length === 1 ? '' : 's'} in no CRM
                  group (no CRM access)
                </summary>
                <p>{r.withoutRole.map(p => `${p.name} (${p.email})`).join(', ')}</p>
              </details>
            )}
            {r.removed.length > 0 && (
              <p className={styles.muted}>
                Deleted in Google, will lose access: {r.removed.join(', ')}
              </p>
            )}
          </section>
        ))}

        {losing.length > 0 && (
          <p className={styles.warnBox}>
            <AlertTriangle size={15} />
            <span>
              {losing.length} {losing.length === 1 ? 'person' : 'people'} would lose CRM access. Add
              them to a CRM group first if they should keep it.
            </span>
          </p>
        )}

        <div className={styles.formActions}>
          <Button secondary onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!preview || applying} onClick={() => void apply()}>
            {applying ? 'Applying…' : 'Apply'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
