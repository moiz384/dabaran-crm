import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import {
  MAILBOX_ACCESS_LABEL,
  type MailboxAccessLevel,
  type MailboxAccessResponse,
  type MailboxSyncStatus,
  type Member,
} from '@dabaran/shared';
import { Avatar, Button, Modal } from '@/components/ui';
import type { MailboxActions } from './MailboxesCard';
import styles from '@/styles/CRM.module.css';

const LEVELS: MailboxAccessLevel[] = ['read', 'send'];

/**
 * Admin: who can use one shared mailbox (e.g. projects@dabaran.com). "Can read" puts its
 * conversations in their Inbox; "Can read and send" also lets them reply and write from it.
 * Each change is saved straight away and recorded in the audit log.
 */
export function MailboxAccessModal({
  mailbox,
  members,
  actions,
  onClose,
  onRemoved,
}: {
  mailbox: MailboxSyncStatus;
  members: Member[];
  actions: MailboxActions;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const [data, setData] = useState<MailboxAccessResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState('');
  const [level, setLevel] = useState<MailboxAccessLevel>('read');

  useEffect(() => {
    void actions.access(mailbox.id).then(setData);
    // Load once when it opens.
  }, []);

  const change = async (memberId: string, access: MailboxAccessLevel | 'none') => {
    setBusy(true);
    const result = await actions.setAccess(mailbox.id, memberId, access);
    if (result) setData(result);
    setBusy(false);
    return Boolean(result);
  };

  const remove = async (memberId: string, name: string) => {
    if (
      !window.confirm(
        `Take ${mailbox.address} away from ${name}?\n\nIts conversations leave their Inbox, unless they're linked to a project, assigned to them or they're on them.`,
      )
    ) {
      return;
    }
    await change(memberId, 'none');
  };

  const removeMailbox = async () => {
    if (
      !window.confirm(
        `Remove ${mailbox.address} from the CRM?\n\nNobody can read or send from it here any more, and its copies are removed from the CRM, including conversations linked to projects unless another mailbox also has them. Nothing changes in Gmail itself.`,
      )
    ) {
      return;
    }
    setBusy(true);
    const done = await actions.remove(mailbox.id, mailbox.address);
    setBusy(false);
    if (done) onRemoved();
  };

  const people = data?.people ?? [];
  const has = new Set(people.map(p => p.memberId));
  const others = members.filter(m => !has.has(m.id)).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Modal title={`Who can use ${mailbox.address}`} onClose={onClose} wide>
      <div className={styles.manageBody}>
        <p className={styles.muted}>
          <strong>Can read</strong>: its conversations appear in their Inbox.{' '}
          <strong>Can read and send</strong>: they can also reply and write new email from{' '}
          {mailbox.address}. Changes are saved straight away and recorded in the Audit Log.
        </p>

        {!data && <p className={styles.tableNote}>Loading…</p>}
        {data && (
          <ul className={styles.accessList}>
            {people.map(p => (
              <li key={p.memberId}>
                <span className={styles.staffPerson}>
                  <Avatar name={p.name} size="sm" />
                  <span>
                    <strong>{p.name}</strong>
                    <small className={styles.staffMeta}>{p.email ?? ''}</small>
                  </span>
                </span>
                <select
                  aria-label={`${p.name}'s access`}
                  value={p.access}
                  disabled={busy}
                  onChange={e => void change(p.memberId, e.target.value as MailboxAccessLevel)}
                >
                  {LEVELS.map(l => (
                    <option key={l} value={l}>
                      {MAILBOX_ACCESS_LABEL[l]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={styles.textLink}
                  disabled={busy}
                  onClick={() => void remove(p.memberId, p.name)}
                >
                  Remove
                </button>
              </li>
            ))}
            {!people.length && (
              <li className={styles.muted}>Nobody can use it yet. Add someone below.</li>
            )}
          </ul>
        )}

        {data && (
          <div className={styles.accessAdd}>
            <label className={styles.fieldLabel}>
              <span>Add a person</span>
              <select value={adding} disabled={busy} onChange={e => setAdding(e.target.value)}>
                <option value="">Choose someone…</option>
                {others.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.email ? ` · ${m.email}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.fieldLabel}>
              <span>Access</span>
              <select
                value={level}
                disabled={busy}
                onChange={e => setLevel(e.target.value as MailboxAccessLevel)}
              >
                {LEVELS.map(l => (
                  <option key={l} value={l}>
                    {MAILBOX_ACCESS_LABEL[l]}
                  </option>
                ))}
              </select>
            </label>
            <Button
              disabled={!adding || busy}
              onClick={() =>
                void change(adding, level).then(ok => {
                  if (ok) setAdding('');
                })
              }
            >
              Add
            </Button>
          </div>
        )}

        <div className={styles.formActions}>
          <button
            type="button"
            className={styles.dangerLink}
            disabled={busy}
            onClick={() => void removeMailbox()}
          >
            <Trash2 size={14} /> Remove this mailbox from the CRM
          </button>
          <Button secondary onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Modal>
  );
}
