import { useState } from 'react';
import { CheckCircle2, PlugZap, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import type { GoogleStatusResponse } from '@dabaran/shared';
import { Button, Card, PageHeading, Pill } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/** Static list for now — none of these services are connected yet (see README). */
const INTEGRATIONS = [
  {
    name: 'Google Workspace · dabaran.com',
    description: 'Staff directory, client emails and sending',
  },
  { name: 'Google Workspace · kinetic-flow.com', description: 'Internal staff directory' },
  { name: 'Fathom', description: 'Meeting notes and summaries' },
  {
    name: 'payment.dabaran.com',
    description: 'Verified paid order and recurring-payment intake',
  },
];

/** Admin-only integrations overview (Figma A09). */
export function IntegrationsPage({
  onTestGoogle,
}: {
  onTestGoogle: () => Promise<GoogleStatusResponse | null>;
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
              the staff directory, and your own Gmail. Nothing is changed.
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
                <Pill kind="Planning">Needs connection</Pill>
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
