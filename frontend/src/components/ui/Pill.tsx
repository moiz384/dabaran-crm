import type { ReactNode } from 'react';
import styles from '@/styles/CRM.module.css';

/** Status label → colour. Anything not listed is grey. */
const TONE_BY_LABEL: Record<string, 'Red' | 'Amber' | 'Green' | 'Purple'> = {
  Overdue: 'Red',
  Blocked: 'Red',
  Planning: 'Amber',
  'At risk': 'Amber',
  'On hold': 'Amber',
  Completed: 'Green',
  'In progress': 'Purple',
  // Review steps
  'In review': 'Amber',
  'Changes requested': 'Red',
  'QA approved': 'Green',
  'Sent to client': 'Purple',
  // Task priority and board cards
  Urgent: 'Red',
  High: 'Amber',
  Done: 'Green',
  // Staff (People & Roles)
  Active: 'Green',
  Deactivated: 'Red',
  'Not signed in yet': 'Amber',
  Admin: 'Purple',
};

const toneClass = (label: string) => styles['pill' + (TONE_BY_LABEL[label] ?? 'Grey')];

/**
 * Small coloured status badge.
 * `kind` picks the colour; when omitted, the text itself is used.
 */
export function Pill({ children, kind }: { children: ReactNode; kind?: string }) {
  const label = kind || String(children);
  return <span className={`${styles.pill} ${toneClass(label)}`}>{children}</span>;
}
