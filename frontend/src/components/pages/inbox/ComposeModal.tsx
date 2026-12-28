import { useState } from 'react';
import { Send } from 'lucide-react';
import {
  emailDomain,
  parseAddressList,
  validateOutgoingEmail,
  type ComposeInput,
  type CRMState,
  type Mailbox,
} from '@dabaran/shared';
import { projectTitle } from '@/lib/selectors';
import { Button, Modal } from '@/components/ui';
import { AttachmentChips } from './AttachmentChips';
import { RichEditor } from './RichEditor';
import { useAttachments } from './useAttachments';
import styles from '@/styles/CRM.module.css';

/** A new email from one of the member's mailboxes, optionally linked to a project. */
export function ComposeModal({
  state,
  mailboxes,
  defaultMailboxId = null,
  defaultProjectId,
  onClose,
  onSend,
}: {
  state: CRMState;
  /** Every connected mailbox; only the ones the member may send from are offered. */
  mailboxes: Mailbox[];
  /** Send from this one when you can (the account picked in the Inbox). */
  defaultMailboxId?: string | null;
  defaultProjectId: string | null;
  onClose: () => void;
  onSend: (input: ComposeInput, fromAddress: string) => Promise<boolean>;
}) {
  const sendable = mailboxes.filter(m => m.canSend && m.status === 'connected');
  const [mailboxId, setMailboxId] = useState(
    sendable.find(m => m.id === defaultMailboxId)?.id ?? sendable[0]?.id ?? '',
  );
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [subject, setSubject] = useState('');
  const [projectId, setProjectId] = useState(defaultProjectId ?? '');
  const [html, setHtml] = useState('');
  const [problem, setProblem] = useState('');
  const [sending, setSending] = useState(false);

  const mailbox = sendable.find(m => m.id === mailboxId);
  const files = useAttachments();

  const send = async () => {
    if (!mailbox) return;
    const input: ComposeInput = {
      mailboxId,
      to: parseAddressList(to),
      cc: parseAddressList(cc),
      bcc: parseAddressList(bcc),
      subject: subject.trim(),
      html,
      projectId: projectId || null,
    };
    try {
      validateOutgoingEmail({
        mailbox,
        to: input.to,
        cc: input.cc ?? [],
        bcc: input.bcc ?? [],
        html,
        subject: input.subject,
        internalDomains: mailboxes.map(m => emailDomain(m.address)),
      });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Check the email');
      return;
    }
    setProblem('');
    setSending(true);
    input.attachments = await files.toPayload();
    const sent = await onSend(input, mailbox.address);
    setSending(false);
    if (sent) onClose();
  };

  return (
    <Modal title="New email" onClose={onClose} wide>
      <div className={`${styles.manageBody} ${styles.composeBody}`}>
        <label className={styles.fieldLabel}>
          <span>From</span>
          <select value={mailboxId} onChange={e => setMailboxId(e.target.value)}>
            {sendable.map(m => (
              <option key={m.id} value={m.id}>
                {m.address}
                {m.canEmailClients ? '' : ' (internal only)'}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.formRow}>
          <label className={styles.fieldLabel}>
            <span>To</span>
            <input
              value={to}
              onChange={e => setTo(e.target.value)}
              placeholder="name@company.com, separate several with commas"
            />
          </label>
          <label className={styles.fieldLabel}>
            <span>Cc</span>
            <input value={cc} onChange={e => setCc(e.target.value)} placeholder="Optional" />
          </label>
        </div>
        <div className={styles.formRow}>
          <label className={styles.fieldLabel}>
            <span>Bcc</span>
            <input
              value={bcc}
              onChange={e => setBcc(e.target.value)}
              placeholder="Optional · they receive it, nobody else sees them"
            />
          </label>
          <span />
        </div>
        <div className={styles.formRow}>
          <label className={styles.fieldLabel}>
            <span>Subject</span>
            <input value={subject} onChange={e => setSubject(e.target.value)} />
          </label>
          <label className={styles.fieldLabel}>
            <span>Project</span>
            <select value={projectId} onChange={e => setProjectId(e.target.value)}>
              <option value="">Not linked</option>
              {state.projects.map(p => (
                <option key={p.id} value={p.id}>
                  {projectTitle(state, p)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <RichEditor
          label="Message"
          placeholder="Write your email with formatting and links…"
          resetKey={0}
          onChange={setHtml}
          onAttach={files.open}
        />
        <AttachmentChips attachments={files} />
        {problem && (
          <p className={styles.formError} role="alert">
            {problem}
          </p>
        )}
        <div className={styles.formActions}>
          <Button secondary onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!mailbox || sending} onClick={() => void send()}>
            <Send size={15} /> {sending ? 'Sending…' : 'Send email'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
