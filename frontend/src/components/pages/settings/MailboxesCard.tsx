import { useEffect, useRef, useState } from 'react';
import { Mail, Plus } from 'lucide-react';
import type { MailboxesResponse, MailboxSyncStatus } from '@dabaran/shared';
import { DEMO_MODE } from '@/lib/config';
import { Button, Card, Pill } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

const STATUS_TEXT: Record<MailboxSyncStatus['status'], string> = {
  waiting: 'Not imported yet',
  importing: 'Importing',
  up_to_date: 'Up to date',
  error: 'Problem',
  disconnected: 'Disconnected',
};
const STATUS_PILL: Record<MailboxSyncStatus['status'], string> = {
  waiting: 'Planning',
  importing: 'In progress',
  up_to_date: 'Active',
  error: 'Overdue',
  disconnected: 'Disconnected', // grey
};

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

/**
 * Admin: the Gmail mailboxes copied into the shared inbox, their import progress, and shared
 * addresses. On Vercel Hobby the first import runs while this page is open (Import keeps
 * calling the server until everything is in); after that a daily job and opening the Inbox
 * keep mail current.
 */
export function MailboxesCard({
  onList,
  onSync,
  onAdd,
}: {
  onList: () => Promise<MailboxesResponse | null>;
  onSync: () => Promise<MailboxesResponse | null>;
  onAdd: (address: string, displayName: string) => Promise<MailboxesResponse | null>;
}) {
  const [data, setData] = useState<MailboxesResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [rounds, setRounds] = useState(0);
  const stop = useRef(false);
  const [address, setAddress] = useState('');
  const [name, setName] = useState('');

  useEffect(() => {
    if (!DEMO_MODE) void onList().then(setData);
    // Load once when the page opens; stop an import loop when leaving the page.
    return () => {
      stop.current = true;
    };
  }, []);

  /** Keeps asking the server to continue until every mailbox is up to date (or Stop). */
  const run = async () => {
    stop.current = false;
    setRunning(true);
    setRounds(0);
    let failures = 0;
    for (let round = 1; !stop.current; round++) {
      setRounds(round);
      const result = await onSync();
      if (!result) {
        // A round that times out keeps what it saved; try again a couple of times.
        if (++failures > 2) break;
        await new Promise(r => setTimeout(r, 3_000));
        continue;
      }
      failures = 0;
      setData(result);
      if (!result.remaining) break;
    }
    setRunning(false);
  };

  const add = async () => {
    const result = await onAdd(address.trim(), name.trim());
    if (result) {
      setData(result);
      setAddress('');
      setName('');
    }
  };

  const boxes = data?.mailboxes ?? [];
  const imported = boxes.reduce((n, b) => n + b.importedThreads, 0);

  return (
    <Card className={styles.googleCheck}>
      <div className={styles.googleCheckHead}>
        <div>
          <h2>Gmail mailboxes</h2>
          <p className={styles.muted}>
            Each person&apos;s own mailbox is copied in when they sign in and open their Inbox (the
            last year, without spam, bin, promotions or social mail), and kept current each morning
            and whenever they open the Inbox. Nobody reads other people&apos;s mail; conversations
            linked to a project are visible to everyone. Shared addresses are synced from here.
          </p>
        </div>
        {!DEMO_MODE && (
          <div className={styles.headingActions}>
            {running ? (
              <Button secondary onClick={() => (stop.current = true)}>
                Stop
              </Button>
            ) : (
              <Button onClick={() => void run()}>
                <Mail size={15} /> Sync shared mailboxes
              </Button>
            )}
          </div>
        )}
      </div>

      {DEMO_MODE && <p className={styles.tableNote}>Demo mode doesn&apos;t connect to Gmail.</p>}

      {running && (
        <p className={styles.noteBox}>
          Working… round {rounds}, {imported.toLocaleString('en-US')} conversations so far. Keep
          this page open until it finishes; you can stop and continue later.
        </p>
      )}

      {data && (
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>MAILBOX</th>
                <th>STATUS</th>
                <th>CONVERSATIONS</th>
                <th>LAST SYNCED</th>
              </tr>
            </thead>
            <tbody>
              {boxes.map(b => (
                <tr key={b.id}>
                  <td>
                    <strong>{b.displayName}</strong>
                    <small>
                      {b.address}
                      {b.kind === 'shared' ? ' · shared' : ''}
                    </small>
                  </td>
                  <td>
                    <Pill kind={STATUS_PILL[b.status]}>{STATUS_TEXT[b.status]}</Pill>
                    {b.error && <small className={styles.error}>{b.error}</small>}
                  </td>
                  <td>{b.importedThreads.toLocaleString('en-US')}</td>
                  <td>{when(b.lastSyncedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!boxes.length && (
            <p className={styles.tableNote}>
              No mailboxes yet. They appear as people sign in and open their Inbox.
            </p>
          )}
        </div>
      )}

      {!DEMO_MODE && data && (
        <div className={styles.addMailbox}>
          <label className={styles.fieldLabel}>
            <span>Add a shared address</span>
            <input
              value={address}
              onChange={e => setAddress(e.target.value)}
              placeholder="projects@dabaran.com"
            />
          </label>
          <label className={styles.fieldLabel}>
            <span>Name</span>
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Dabaran Projects"
            />
          </label>
          <Button secondary disabled={!address.trim() || running} onClick={() => void add()}>
            <Plus size={15} /> Add
          </Button>
          <small className={styles.muted}>
            Must be a real user account in Google (not a Group). You get access to it; others are
            given access separately.
          </small>
        </div>
      )}
    </Card>
  );
}
