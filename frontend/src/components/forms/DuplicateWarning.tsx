import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/**
 * Overlay shown before saving when similar records already exist (Figma W05 / W14).
 * The user can go back and edit, or create the record anyway.
 */
export function DuplicateWarning({
  title,
  message,
  matches,
  backLabel,
  onBack,
  onCreateAnyway,
}: {
  title: string;
  message: string;
  matches: { id: string; name: string; detail: string }[];
  backLabel: string;
  onBack: () => void;
  onCreateAnyway: () => void;
}) {
  return (
    <div className={styles.duplicateOverlay}>
      <div className={styles.duplicateCard}>
        <AlertCircle size={27} color="#ae7528" />
        <h3>{title}</h3>
        <p>{message}</p>
        {matches.map(match => (
          <div key={match.id} className={styles.duplicateMatch}>
            <strong>{match.name}</strong>
            <small>{match.detail}</small>
          </div>
        ))}
        <div className={styles.formActions}>
          <Button secondary onClick={onBack}>
            {backLabel}
          </Button>
          <button type="button" className={styles.btnPrimary} onClick={onCreateAnyway}>
            Create anyway
          </button>
        </div>
      </div>
    </div>
  );
}
