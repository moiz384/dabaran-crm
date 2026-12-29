import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Archive,
  ArrowLeft,
  Inbox,
  Link2,
  MailOpen,
  Paperclip,
  Send,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  addAddresses,
  addressLabel,
  parseAddressList,
  emailDomain,
  replyRecipients,
  replySubject,
  validateOutgoingEmail,
  type CRMState,
  type EmailAddress,
  type EmailAttachment,
  type EmailMessage,
  type EmailTag,
  type Mailbox,
  type Member,
  type ReplyInput,
  type TagColor,
  type ThreadAction,
  type ThreadResponse,
} from '@dabaran/shared';
import { findMember } from '@/lib/selectors';
import { Avatar, Button } from '@/components/ui';
import { fileSize, fullTime, threadLabel } from './inboxFormat';
import { MessageBody } from './MessageBody';
import { TriageBar } from './TriageBar';
import { AttachmentChips } from './AttachmentChips';
import { RichEditor } from './RichEditor';
import { useAttachments } from './useAttachments';
import styles from '@/styles/CRM.module.css';

const list = (addresses: EmailAddress[]) => addresses.map(addressLabel).join(', ');

/** What you can do to sort a conversation: assign it, tag it. */
export interface TriageActions {
  tags: EmailTag[];
  onAssign: (memberId: string | null) => Promise<void>;
  onTag: (tagId: string, on: boolean) => Promise<void>;
  onCreateTag: (name: string, color: TagColor) => Promise<EmailTag | null>;
  onDeleteTag: (tag: EmailTag) => Promise<void>;
}

/**
 * One conversation (Figma W24/W26): its messages, project link, who it's assigned to, its tags,
 * and the reply box. Used by the Inbox and by a project's Emails section.
 */
export function ThreadView({
  state,
  actor,
  open,
  mailboxes,
  sendingEnabled,
  onBack,
  backLabel = 'Conversations',
  onLink,
  onReply,
  onDownload,
  loadImage,
  onAction,
  triage,
}: {
  state: CRMState;
  actor: Member;
  open: ThreadResponse;
  mailboxes: Mailbox[];
  sendingEnabled: boolean;
  /** Small screens: back to the conversation list. */
  onBack: () => void;
  backLabel?: string;
  onLink: () => void;
  onReply: (input: ReplyInput, fromAddress: string) => Promise<boolean>;
  onDownload: (attachment: EmailAttachment) => void;
  /** Fetches an image shown inside an email (cid:), or null. */
  loadImage: (attachmentId: string) => Promise<Blob | null>;
  onAction: (action: ThreadAction) => Promise<void>;
  triage: TriageActions;
}) {
  const { thread, messages } = open;
  const label = threadLabel(state, thread);
  const linked = Boolean(thread.projectId || thread.clientId);

  // Older messages start collapsed, like Gmail; the latest is always open.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  useEffect(() => setExpanded(new Set()), [thread.id]);

  return (
    <>
      <button type="button" className={`${styles.backLink} ${styles.inboxBack}`} onClick={onBack}>
        <ArrowLeft size={15} /> {backLabel}
      </button>
      <div className={styles.threadHead}>
        {thread.mine && <ThreadTools labels={thread.labels} onAction={onAction} />}
        <h2>{thread.subject}</h2>
        <div className={styles.threadLink}>
          <span className={linked ? undefined : styles.unlinkedLabel}>
            {linked ? label : 'Not linked to a project'}
          </span>
          <button type="button" className={styles.textLink} onClick={onLink}>
            <Link2 size={13} /> {linked ? 'Change project' : 'Link to project'}
          </button>
        </div>
        <TriageBar state={state} actor={actor} thread={thread} {...triage} />
        {!linked && (
          <p className={styles.noteBox}>
            Until it&apos;s linked to a project, only the people whose mailbox it&apos;s in, the
            people on its emails (sender, To, Cc, Bcc) and whoever it&apos;s assigned to can see
            this conversation. Linking it shows it on the project page for everyone.
          </p>
        )}
      </div>

      <div className={styles.messageList}>
        {messages.map((m, i) => {
          const isLatest = i === messages.length - 1;
          const isOpen = isLatest || expanded.has(m.id);
          return (
            <MessageItem
              key={m.id}
              state={state}
              message={m}
              open={isOpen}
              onDownload={onDownload}
              loadImage={loadImage}
              onToggle={
                isLatest
                  ? undefined
                  : () =>
                      setExpanded(prev => {
                        const next = new Set(prev);
                        if (next.has(m.id)) next.delete(m.id);
                        else next.add(m.id);
                        return next;
                      })
              }
            />
          );
        })}
      </div>

      <ReplyBox
        key={thread.id}
        messages={messages}
        threadMailboxIds={thread.mailboxIds}
        mailboxes={mailboxes}
        sendingEnabled={sendingEnabled}
        onReply={onReply}
      />
    </>
  );
}

function MessageItem({
  state,
  message: m,
  open,
  onToggle,
  onDownload,
  loadImage,
}: {
  state: CRMState;
  message: EmailMessage;
  open: boolean;
  onToggle?: () => void;
  onDownload: (attachment: EmailAttachment) => void;
  loadImage: (attachmentId: string) => Promise<Blob | null>;
}) {
  const sender = findMember(state, m.sentById);
  const head = (
    <>
      <Avatar name={addressLabel(m.from)} size="sm" />
      <span className={styles.messageWho}>
        <strong>{addressLabel(m.from)}</strong>
        {open ? (
          <small>
            {m.from.email} · {fullTime(m.sentAt)}
          </small>
        ) : (
          <small className={styles.messagePeek}>{m.text.replace(/\s+/g, ' ')}</small>
        )}
      </span>
      {!open && <small className={styles.messageTime}>{fullTime(m.sentAt)}</small>}
    </>
  );

  return (
    <article className={`${styles.message} ${open ? '' : styles.messageCollapsed}`}>
      {onToggle ? (
        <button
          type="button"
          className={styles.messageHead}
          onClick={onToggle}
          aria-expanded={open}
        >
          {head}
        </button>
      ) : (
        <div className={styles.messageHead}>{head}</div>
      )}
      {open && (
        <>
          <p className={styles.messageMeta}>
            To {list(m.to) || '—'}
            {m.cc.length > 0 && <> · Cc {list(m.cc)}</>}
            {m.bcc.length > 0 && <> · Bcc {list(m.bcc)}</>}
            {sender && <> · Sent from the CRM by {sender.name}</>}
          </p>
          <MessageBody
            html={m.html}
            text={m.text}
            inline={m.attachments.filter(a => a.contentId)}
            loadImage={loadImage}
          />
          {m.attachments.some(a => !a.inline) && (
            <div className={styles.attachments}>
              {m.attachments
                .filter(a => !a.inline)
                .map(a => (
                  <button
                    type="button"
                    key={a.id}
                    className={`${styles.attachment} ${styles.attachmentLink}`}
                    title={`Download ${a.filename}`}
                    onClick={() => onDownload(a)}
                  >
                    <Paperclip size={14} />
                    <span>{a.filename}</span>
                    <small>{fileSize(a.sizeBytes)}</small>
                  </button>
                ))}
            </div>
          )}
        </>
      )}
    </article>
  );
}

function ReplyBox({
  messages,
  threadMailboxIds,
  mailboxes,
  sendingEnabled,
  onReply,
}: {
  messages: EmailMessage[];
  threadMailboxIds: string[];
  mailboxes: Mailbox[];
  sendingEnabled: boolean;
  onReply: (input: ReplyInput, fromAddress: string) => Promise<boolean>;
}) {
  const sendable = mailboxes.filter(m => m.canSend && m.status === 'connected');
  // Prefer the mailbox the conversation arrived in, then any client-facing one.
  const preferred =
    sendable.find(m => threadMailboxIds.includes(m.id)) ??
    sendable.find(m => m.canEmailClients) ??
    sendable[0];
  const [mailboxId, setMailboxId] = useState(preferred?.id ?? '');
  const [replyAll, setReplyAll] = useState(false);
  const [showCopies, setShowCopies] = useState(false);
  const [extraCc, setExtraCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [html, setHtml] = useState('');
  const [resetKey, setResetKey] = useState(0);
  const [problem, setProblem] = useState('');
  const [sending, setSending] = useState(false);
  const [sentOnce, setSentOnce] = useState(false);

  const mailbox = sendable.find(m => m.id === mailboxId);
  const recipients = useMemo(() => {
    const base = mailbox
      ? replyRecipients(messages, mailbox.address, replyAll)
      : { to: [], cc: [] };
    const cc = addAddresses(base.cc, parseAddressList(extraCc), base.to);
    return { to: base.to, cc, bcc: addAddresses([], parseAddressList(bcc), [...base.to, ...cc]) };
  }, [messages, mailbox, replyAll, extraCc, bcc]);
  const canWrite = sendingEnabled && Boolean(mailbox);
  const files = useAttachments();

  const send = async () => {
    if (!mailbox) return;
    try {
      validateOutgoingEmail({
        mailbox,
        to: recipients.to.map(a => a.email),
        cc: recipients.cc.map(a => a.email),
        bcc: recipients.bcc.map(a => a.email),
        html,
        subject: replySubject(messages[messages.length - 1]?.subject ?? ''),
        internalDomains: mailboxes.map(m => emailDomain(m.address)),
      });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Check the reply');
      return;
    }
    setProblem('');
    setSending(true);
    const attachments = await files.toPayload();
    const sent = await onReply(
      {
        mailboxId,
        html,
        replyAll,
        cc: parseAddressList(extraCc),
        bcc: parseAddressList(bcc),
        attachments,
      },
      mailbox.address,
    );
    setSending(false);
    if (sent) {
      setSentOnce(true);
      setResetKey(k => k + 1);
      files.clear();
      setExtraCc('');
      setBcc('');
    }
  };

  return (
    <div className={styles.replyBox}>
      <div className={styles.replyTop}>
        <label className={styles.fieldLabel}>
          <span>Reply via authorized mailbox</span>
          <select
            value={mailboxId}
            disabled={!sendable.length || sending}
            onChange={e => setMailboxId(e.target.value)}
          >
            {!sendable.length && <option value="">No mailbox you can send from</option>}
            {sendable.map(m => (
              <option key={m.id} value={m.id}>
                {m.address}
                {m.canEmailClients ? '' : ' (internal only)'}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.segmented} role="group" aria-label="Reply to">
          <button
            type="button"
            aria-pressed={!replyAll}
            className={replyAll ? '' : styles.segmentOn}
            onClick={() => setReplyAll(false)}
          >
            Reply
          </button>
          <button
            type="button"
            aria-pressed={replyAll}
            className={replyAll ? styles.segmentOn : ''}
            onClick={() => setReplyAll(true)}
          >
            Reply all
          </button>
        </div>
      </div>
      {mailbox && (
        <p className={styles.messageMeta}>
          To {list(recipients.to) || '—'}
          {recipients.cc.length > 0 && <> · Cc {list(recipients.cc)}</>}
          {recipients.bcc.length > 0 && <> · Bcc {list(recipients.bcc)}</>}
          {!showCopies && (
            <>
              {' · '}
              <button type="button" className={styles.textLink} onClick={() => setShowCopies(true)}>
                Cc / Bcc
              </button>
            </>
          )}
        </p>
      )}
      {showCopies && (
        <div className={styles.formRow}>
          <label className={styles.fieldLabel}>
            <span>Also Cc</span>
            <input
              value={extraCc}
              onChange={e => setExtraCc(e.target.value)}
              placeholder="name@company.com"
            />
          </label>
          <label className={styles.fieldLabel}>
            <span>Bcc</span>
            <input
              value={bcc}
              onChange={e => setBcc(e.target.value)}
              placeholder="They receive it, nobody else sees them"
            />
          </label>
        </div>
      )}
      <RichEditor
        label="Reply"
        placeholder={
          sentOnce ? 'Compose another reply…' : 'Write your reply with formatting and links…'
        }
        disabled={!canWrite || sending}
        resetKey={resetKey}
        onChange={setHtml}
        onAttach={files.open}
      />
      <AttachmentChips attachments={files} />
      {!sendingEnabled && (
        <p className={styles.noteBox}>
          Sending from the CRM turns on once the Gmail connection is set up. Reply from Gmail for
          now.
        </p>
      )}
      {sendingEnabled && !sendable.length && (
        <p className={styles.noteBox}>
          You can read this conversation but can&apos;t send from any connected mailbox. Ask an
          Admin for send access.
        </p>
      )}
      {problem && (
        <p className={styles.formError} role="alert">
          {problem}
        </p>
      )}
      <div className={styles.replyActions}>
        <Button disabled={!canWrite || sending} onClick={() => void send()}>
          <Send size={15} /> {sending ? 'Sending…' : sentOnce ? 'Reply again' : 'Send reply'}
        </Button>
      </div>
    </div>
  );
}

/**
 * Gmail-style actions for a conversation in your own mailbox; what's offered depends on where
 * it is (Inbox, archived, Spam, Trash). Only shown for conversations in your own mailbox.
 */
function ThreadTools({
  labels,
  onAction,
}: {
  labels: string[];
  onAction: (action: ThreadAction) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const has = (l: string) => labels.includes(l);
  const tools: { action: ThreadAction; label: string; icon: ReactNode }[] = has('TRASH')
    ? [{ action: 'untrash', label: 'Restore from Trash', icon: <Undo2 size={16} /> }]
    : has('SPAM')
      ? [
          { action: 'not_spam', label: 'Not spam', icon: <ShieldCheck size={16} /> },
          { action: 'trash', label: 'Delete', icon: <Trash2 size={16} /> },
        ]
      : [
          has('INBOX')
            ? { action: 'archive', label: 'Archive', icon: <Archive size={16} /> }
            : { action: 'inbox', label: 'Move to Inbox', icon: <Inbox size={16} /> },
          { action: 'trash', label: 'Delete', icon: <Trash2 size={16} /> },
          { action: 'spam', label: 'Report spam', icon: <ShieldAlert size={16} /> },
          has('STARRED')
            ? {
                action: 'unstar',
                label: 'Remove star',
                icon: <Star size={16} fill="currentColor" />,
              }
            : { action: 'star', label: 'Star', icon: <Star size={16} /> },
          { action: 'unread', label: 'Mark as unread', icon: <MailOpen size={16} /> },
        ];
  return (
    <div className={styles.threadTools} role="toolbar" aria-label="Conversation actions">
      {tools.map(t => (
        <button
          type="button"
          key={t.action}
          title={t.label}
          aria-label={t.label}
          disabled={busy}
          className={t.action === 'unstar' ? styles.toolOn : undefined}
          onClick={() => {
            setBusy(true);
            void onAction(t.action).finally(() => setBusy(false));
          }}
        >
          {t.icon}
        </button>
      ))}
    </div>
  );
}
