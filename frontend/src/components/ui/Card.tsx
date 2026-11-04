import type { ReactNode } from 'react';
import styles from '@/styles/CRM.module.css';

/** White rounded panel used for every content block. */
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`${styles.card} ${className}`}>{children}</section>;
}

/** Title row at the top of a card, with optional subtitle or right-hand content. */
export function CardHeader({ children }: { children: ReactNode }) {
  return <div className={styles.cardHeader}>{children}</div>;
}
