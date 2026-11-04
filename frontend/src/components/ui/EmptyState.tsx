import type { ReactNode } from 'react';
import { FolderKanban } from 'lucide-react';
import styles from '@/styles/CRM.module.css';

/** Placeholder shown when a list has nothing to display. */
export function EmptyState({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: ReactNode;
}) {
  return (
    <div className={styles.empty}>
      <FolderKanban size={28} />
      <h3>{title}</h3>
      <p>{subtitle}</p>
      {action}
    </div>
  );
}
