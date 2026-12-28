import { AtSign, Paperclip, UserCheck } from 'lucide-react';
import type { CRMState, EmailTag, ThreadSummary } from '@dabaran/shared';
import { findMember } from '@/lib/selectors';
import { listTime, threadLabel } from './inboxFormat';
import { TagChip } from './TriageBar';
import styles from '@/styles/CRM.module.css';

/** At most this many tags on a list row; the rest show as "+2". */
const ROW_TAGS = 3;

/** One conversation in a list: project, who, subject, snippet, tags and who it's assigned to. */
export function ThreadRow({
  state,
  thread: t,
  who,
  account,
  tags,
  selected,
  showProject = true,
  actorId,
  onOpen,
}: {
  state: CRMState;
  thread: ThreadSummary;
  /** The other party, e.g. "Taylor Chen" or "To Taylor Chen". */
  who: string;
  /** Which of your accounts it came to, when you have several and see them all together. */
  account?: string;
  /** Every tag, to look up this conversation's. */
  tags: EmailTag[];
  selected: boolean;
  /** Off on a project page, where every row is the same project. */
  showProject?: boolean;
  actorId: string;
  onOpen: () => void;
}) {
  const onThread = t.tagIds
    .map(id => tags.find(tag => tag.id === id))
    .filter((tag): tag is EmailTag => Boolean(tag));
  const assignee = findMember(state, t.assignedTo);

  return (
    <button
      type="button"
      className={`${styles.threadItem} ${selected ? styles.threadSelected : ''} ${t.unread ? styles.threadUnread : ''}`}
      aria-current={selected}
      onClick={onOpen}
    >
      <span className={styles.threadTop}>
        {showProject ? (
          <span
            className={t.projectId || t.clientId ? styles.threadProject : styles.threadUnassigned}
          >
            {threadLabel(state, t)}
          </span>
        ) : (
          <span className={styles.threadFrom}>
            {who}
            {t.messageCount > 1 && <small> ({t.messageCount})</small>}
          </span>
        )}
        <small>{listTime(t.lastMessageAt)}</small>
      </span>
      {showProject && (
        <span className={styles.threadFrom}>
          {who}
          {t.messageCount > 1 && <small> ({t.messageCount})</small>}
        </span>
      )}
      <span className={styles.threadSubject}>
        {t.unread && <i className={styles.unreadDot} aria-label="Unread" />}
        {t.subject}
        {t.hasAttachments && <Paperclip size={12} aria-label="Has attachments" />}
      </span>
      <span className={styles.threadSnippet}>{t.snippet}</span>
      {(onThread.length > 0 || assignee || account) && (
        <span className={styles.threadMeta}>
          {account && (
            <small className={styles.threadAccount}>
              <AtSign size={11} aria-hidden />
              {account}
            </small>
          )}
          {onThread.slice(0, ROW_TAGS).map(tag => (
            <TagChip key={tag.id} tag={tag} />
          ))}
          {onThread.length > ROW_TAGS && (
            <small className={styles.tagMore}>+{onThread.length - ROW_TAGS}</small>
          )}
          {assignee && (
            <small
              className={`${styles.threadAssignee} ${assignee.id === actorId ? styles.threadAssigneeMe : ''}`}
            >
              <UserCheck size={12} aria-hidden />
              {assignee.id === actorId ? 'You' : assignee.name}
            </small>
          )}
        </span>
      )}
    </button>
  );
}
