import { useState, type FormEvent } from 'react';
import type { CRMController } from '@/lib/useCRM';
import { Button, Modal } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/** "Create client" modal (Figma A17). */
export function ClientForm({ store, onClose }: { store: CRMController; onClose: () => void }) {
  const [legalName, setLegalName] = useState('');
  const [brandName, setBrandName] = useState('');
  const [summary, setSummary] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await store.addClientAction(legalName, brandName, summary);
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <Modal title="Create client" onClose={onClose}>
      <form className={styles.simpleForm} onSubmit={e => void submit(e)}>
        <label className={styles.fieldLabel}>
          Legal company name *
          <input required value={legalName} onChange={e => setLegalName(e.target.value)} />
        </label>
        <label className={styles.fieldLabel}>
          Brand / trading name
          <input value={brandName} onChange={e => setBrandName(e.target.value)} />
        </label>
        <label className={styles.fieldLabel}>
          Brief client overview
          <textarea rows={3} value={summary} onChange={e => setSummary(e.target.value)} />
        </label>
        <div className={styles.formActions}>
          <Button secondary onClick={onClose}>
            Cancel
          </Button>
          <button className={styles.btnPrimary} type="submit" disabled={saving}>
            Create client
          </button>
        </div>
      </form>
    </Modal>
  );
}
