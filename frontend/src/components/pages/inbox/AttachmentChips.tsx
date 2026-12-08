import { Paperclip, X } from 'lucide-react';
import { fileSize } from './inboxFormat';
import type { Attachments } from './useAttachments';
import styles from '@/styles/CRM.module.css';

/** The files picked for an outgoing email, plus the hidden file picker the editor opens. */
export function AttachmentChips({ attachments }: { attachments: Attachments }) {
  return (
    <>
      <input
        ref={attachments.input}
        type="file"
        multiple
        hidden
        onChange={e => attachments.add(e.target.files)}
      />
      {attachments.files.length > 0 && (
        <div className={styles.attachments}>
          {attachments.files.map((f, i) => (
            <span key={`${f.name}-${i}`} className={styles.attachment}>
              <Paperclip size={14} />
              <span>{f.name}</span>
              <small>{fileSize(f.size)}</small>
              <button
                type="button"
                className={styles.chipRemove}
                aria-label={`Remove ${f.name}`}
                onClick={() => attachments.remove(i)}
              >
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
      )}
      {attachments.problem && (
        <p className={styles.formError} role="alert">
          {attachments.problem}
        </p>
      )}
    </>
  );
}
