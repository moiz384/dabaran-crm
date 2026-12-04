import { PlugZap, ShieldCheck } from 'lucide-react';
import { Card, PageHeading, Pill } from '@/components/ui';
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
export function IntegrationsPage() {
  return (
    <>
      <PageHeading
        title="Integrations"
        sub="Connected services and payment intake configuration."
      />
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
