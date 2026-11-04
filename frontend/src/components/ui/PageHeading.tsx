import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import styles from '@/styles/CRM.module.css';

/** Page title + subtitle, with an optional action (button or pill) on the right. */
export function PageHeading({
  title,
  sub,
  action,
}: {
  title: string;
  sub: string;
  action?: ReactNode;
}) {
  return (
    <div className={styles.heading}>
      <div>
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      {action}
    </div>
  );
}

/** "← All projects" style link shown above detail pages. */
export function BackLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button className={styles.backLink} onClick={onClick}>
      <ArrowLeft size={16} /> {label}
    </button>
  );
}
