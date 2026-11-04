import styles from '@/styles/CRM.module.css';
import { Card } from './Card';

export type StatTone = 'purple' | 'red' | 'green';

const TONE_CLASS: Record<StatTone, string> = {
  purple: '',
  red: styles.statRed,
  green: styles.statGreen,
};

/** Number tile used in the row of three at the top of dashboards and detail pages. */
export function Stat({
  label,
  value,
  subtitle,
  kind = 'purple',
}: {
  label: string;
  value: string | number;
  subtitle: string;
  kind?: StatTone;
}) {
  return (
    <Card className={styles.stat}>
      <span className={`${styles.statIcon} ${TONE_CLASS[kind]}`}>
        <span />
      </span>
      <span className={styles.statLabel}>{label}</span>
      <div className={styles.statRow}>
        <strong>{value}</strong>
        <small>{subtitle}</small>
      </div>
    </Card>
  );
}
