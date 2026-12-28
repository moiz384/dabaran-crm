import { useState } from 'react';
import { CheckCircle2, PlugZap, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import type { GoogleStatusResponse, MailboxesResponse } from '@dabaran/shared';
import { Button, Card, PageHeading, Pill } from '@/components/ui';
import { MailboxesCard } from './MailboxesCard';
import styles from '@/styles/CRM.module.css';

/** Connection status of each outside service (see README "Connected-service status"). */
const INTEGRATIONS = [
  {
    name: 'Google Workspace · dabaran.com',
    description: 'Staff directory, roles from CRM groups, and Gmail',
    status: 'Connected',
    tone: 'Active',
  },
  {
    name: 'Google Workspace · kinetic-flow.com',
    description: 'Staff directory, roles from CRM groups, and Gmail',
    status: 'Connected',
    tone: 'Active',
  },
  {
    name: 'Fathom',
    description: 'Meeting notes and summaries',
    status: 'Needs connection',
    tone: 'Planning',
  },
  {
    name: 'payment.dabaran.com',
    description: 'Verified paid order and recurring-payment intake',
    status: 'Needs connection',
    tone: 'Planning',
  },
];

/** Admin-only integrations overview (Figma A09). */
export function IntegrationsPage({
  onTestGoogle,
  mailboxes,
}: {
  onTestGoogle: () => Promise<GoogleStatusResponse | null>;
  mailboxes: {
    list: () => Promise<MailboxesResponse | null>;
    sync: () => Promise<MailboxesResponse | null>;
    add: (address: string, displayName: string) => Promise<MailboxesResponse | null>;
  };
}) {
  const [result, setResult] = useState<GoogleStatusResponse | null>(null);
  const [testing, setTesting] = useState(false);

  const test = async () => {
    setTesting(true);
    setResult(await onTestGoogle());
    setTesting(false);
  };

  return (
    <>
      <PageHeading
        title="Integrations"
        sub="Connected services and payment intake configuration."
      />

      <Card className={styles.googleCheck}>
        <div className={styles.googleCheckHead}>
          <div>
            <h2>Google Workspace connection</h2>
            <p className={styles.muted}>
              Checks that the CRM can reach Google without a stored key: the server&apos;s identity,
              the staff directory of each Workspace (dabaran.com and kinetic-flow.com), and Gmail on
              each. Nothing is changed.
            </p>
          </div>
          <Button secondary disabled={testing} onClick={() => void test()}>
            <RefreshCw size={15} /> {testing ? 'Testing…' : 'Test Google connection'}
          </Button>
        </div>
        {result && (
          <ul className={styles.checkList}>
            {result.checks.map(c => (
              <li key={c.label}>
                {c.ok ? (
                  <CheckCircle2 size={18} className={styles.checkOk} aria-label="Working" />
                ) : (
                  <XCircle size={18} className={styles.checkFail} aria-label="Not working" />
                )}
                <span>
                  <strong>{c.label}</strong>
                  <small>{c.detail}</small>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <MailboxesCard onList={mailboxes.list} onSync={mailboxes.sync} onAdd={mailboxes.add} />

      <div className={styles.integrationsGrid}>
        {INTEGRATIONS.map(service => (
          <Card key={service.name}>
            <div className={styles.integrationCard}>
              <span className={styles.integrationIcon}>
                <PlugZap size={21} />
              </span>
              <div>
                <h2>{service.name}</h2>
                <p>{service.description}</p>
                <Pill kind={service.tone}>{service.status}</Pill>
              </div>
            </div>
          </Card>
        ))}
      </div>
      <div className={styles.nudge}>
        <ShieldCheck size={18} />
        <span>
          Provider contracts, OAuth permissions, and webhook signatures must be verified before
          enabling live sync or email sending.
        </span>
      </div>
    </>
  );
}
