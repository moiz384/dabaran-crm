import type { ReactNode } from 'react';
import styles from '@/styles/CRM.module.css';

/** Two-column "label: value" list used on detail pages. */
export function DetailList({ items }: { items: [label: string, value: ReactNode][] }) {
  return (
    <dl className={styles.detailList}>
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
