import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import styles from '@/styles/CRM.module.css';

/** Centered dialog over a dimmed backdrop. Clicking the backdrop closes it. */
export function Modal({
  children,
  onClose,
  title,
  wide = false,
}: {
  children: ReactNode;
  onClose: () => void;
  title: string;
  wide?: boolean;
}) {
  return (
    <div
      className={styles.modalShade}
      role="presentation"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`${styles.modal} ${wide ? styles.modalWide : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className={styles.modalHead}>
          <h2>{title}</h2>
          <button className={styles.iconButton} onClick={onClose} aria-label="Close">
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
