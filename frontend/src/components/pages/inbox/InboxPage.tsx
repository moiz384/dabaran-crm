import { useState } from 'react';
import { FolderKanban, Mail, MessageSquare, Send } from 'lucide-react';
import type { CRMState } from '@dabaran/shared';
import { projectTitle } from '@/lib/selectors';
import { Card, PageHeading } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/** How many project mailboxes to list in the folder column. */
const FOLDER_LIMIT = 7;

/**
 * Shared inbox shell (Figma W24–W26).
 * Placeholder until the Gmail connection and mail sync are built — see README "Connected-service status".
 */
export function InboxPage({ state }: { state: CRMState }) {
  const [folder, setFolder] = useState('all');
  const [draft, setDraft] = useState('');

  const folders = [
    { id: 'all', name: 'All conversations' },
    { id: 'unassigned', name: 'Unassigned inbox' },
    ...state.projects.slice(0, FOLDER_LIMIT).map(p => ({ id: p.id, name: projectTitle(state, p) })),
  ];

  return (
    <>
      <PageHeading
        title="Shared inbox"
        sub="Project-linked email threads with in-CRM replies when provider authorization is configured."
      />
      <div className={styles.inboxGrid}>
        {/* ── Folders ── */}
        <Card className={styles.inboxFolders}>
          <h2>Project mailboxes</h2>
          {folders.map(f => (
            <button
              className={`${styles.folderItem} ${folder === f.id ? styles.folderSelected : ''}`}
              key={f.id}
              onClick={() => setFolder(f.id)}
            >
              <FolderKanban size={16} />
              {f.name}
            </button>
          ))}
        </Card>

        {/* ── Thread list ── */}
        <Card className={styles.inboxThread}>
          <h2>Conversations</h2>
          <div className={styles.mailEmpty}>
            <Mail size={27} />
            <strong>No connected mailboxes</strong>
            <p>Connect the Google Workspace mailboxes before messages can be fetched or sent.</p>
          </div>
        </Card>

        {/* ── Message + reply ── */}
        <Card className={styles.inboxView}>
          <h2>Message</h2>
          <div className={styles.mailEmpty}>
            <MessageSquare size={27} />
            <strong>Select a conversation</strong>
            <p>
              Thread details, replies, and project linking will appear here once the inbox
              integration is active.
            </p>
          </div>
          <label className={styles.fieldLabel}>
            Reply editor (disabled)
            <textarea
              rows={3}
              disabled
              placeholder="Connect a mailbox to reply…"
              value={draft}
              onChange={e => setDraft(e.target.value)}
            />
          </label>
          <button disabled className={styles.btnPrimary}>
            <Send size={15} /> Send reply
          </button>
        </Card>
      </div>
    </>
  );
}
