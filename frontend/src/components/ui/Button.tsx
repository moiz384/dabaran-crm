import type { ReactNode } from 'react';
import styles from '@/styles/CRM.module.css';

/**
 * Purple primary button, or outlined secondary button.
 * Always `type="button"` so it never submits a surrounding form by accident —
 * use a plain <button type="submit"> for form submission.
 */
export function Button({
  children,
  onClick,
  secondary = false,
  disabled = false,
}: {
  children: ReactNode;
  onClick: () => void;
  secondary?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={secondary ? styles.btnSecondary : styles.btnPrimary}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
