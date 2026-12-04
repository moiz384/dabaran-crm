import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { addressLabel, type CRMState, type Mailbox, type ThreadSummary } from '@dabaran/shared';
import { projectTitle } from '@/lib/selectors';
import { Button, Modal } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

const MAX_RESULTS = 8;

/** Choose the project a conversation belongs to (Figma W25). */
export function LinkThreadModal({
  state,
  thread,
  mailboxes,
  onClose,
  onLink,
}: {
  state: CRMState;
  thread: ThreadSummary;
  mailboxes: Mailbox[];
  onClose: () => void;
  onLink: (projectId: string | null) => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string | null>(thread.projectId);
  const [saving, setSaving] = useState(false);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.projects
      .map(p => ({ id: p.id, title: projectTitle(state, p) }))
      .filter(p => !q || p.title.toLowerCase().includes(q))
      .sort((a, b) => a.title.localeCompare(b.title))
      .slice(0, MAX_RESULTS);
  }, [state, query]);

  const sources = mailboxes
    .filter(m => thread.mailboxIds.includes(m.id))
    .map(m => m.address)
    .join(', ');

  const save = (projectId: string | null) => {
    setSaving(true);
    void onLink(projectId).finally(() => setSaving(false));
  };

  return (
    <Modal title="Link email to a project" onClose={onClose}>
      <div className={styles.manageBody}>
        <p className={styles.muted}>
          {thread.projectId
            ? 'Move this conversation to a different project, or unlink it.'
            : 'This conversation could not be matched automatically. Choose its project.'}
        </p>
        <div className={styles.fieldLabel}>
          <span>Email thread</span>
          <div className={styles.linkThreadBox}>
            <strong>
              {thread.subject} · {addressLabel(thread.from)}
            </strong>
            <small>Source: {sources || 'connected Google mailbox'}</small>
          </div>
        </div>
        <label className={styles.fieldLabel}>
          <span>Search projects</span>
          <div className={styles.fieldSearch}>
            <Search size={16} />
            <input
              autoFocus
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Client or project name"
            />
          </div>
        </label>
        <div className={styles.linkResults} role="listbox" aria-label="Projects">
          {matches.map(p => (
            <button
              type="button"
              key={p.id}
              role="option"
              aria-selected={chosen === p.id}
              className={chosen === p.id ? styles.linkResultSelected : ''}
              onClick={() => setChosen(p.id)}
            >
              {p.title}
            </button>
          ))}
          {!matches.length && <p className={styles.muted}>No projects match “{query}”.</p>}
        </div>
        {!thread.projectId && (
          <p className={styles.noteBox}>
            Once linked, everyone in the CRM can read this conversation, like the rest of the
            project.
          </p>
        )}
        <div className={styles.formActions}>
          {thread.projectId && (
            <button
              type="button"
              className={`${styles.textLink} ${styles.pushLeft}`}
              disabled={saving}
              onClick={() => save(null)}
            >
              Unlink
            </button>
          )}
          <Button secondary onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!chosen || chosen === thread.projectId || saving}
            onClick={() => save(chosen)}
          >
            {saving ? 'Linking…' : 'Link conversation'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
