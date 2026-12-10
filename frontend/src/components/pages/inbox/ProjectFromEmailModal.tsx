import { useState } from 'react';
import {
  DEPARTMENTS,
  type Client,
  type CRMState,
  type Department,
  type EmailAnalysis,
  type Project,
  type ProjectInput,
} from '@dabaran/shared';
import { Button, Modal } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

const NEW_CLIENT = '__new__';

/**
 * "Create project" pre-filled from an email analysis. Everything is editable; nothing is saved
 * until Create. A new client is added first when the email is from someone the CRM doesn't know.
 * The conversation is then linked to the new project.
 */
export function ProjectFromEmailModal({
  state,
  analysis,
  onCreateClient,
  onCreateProject,
  onLink,
  onClose,
}: {
  state: CRMState;
  analysis: EmailAnalysis;
  onCreateClient: (
    legalName: string,
    brandName: string,
    summary: string,
  ) => Promise<Client | undefined>;
  onCreateProject: (input: ProjectInput) => Promise<Project | undefined>;
  onLink: (projectId: string) => Promise<void>;
  onClose: () => void;
}) {
  const a = analysis;
  const [clientId, setClientId] = useState(a.client.matchedClientId ?? NEW_CLIENT);
  const [legalName, setLegalName] = useState(a.client.legalName ?? a.client.brandName ?? '');
  const [brandName, setBrandName] = useState(a.client.brandName ?? a.client.legalName ?? '');
  const [name, setName] = useState(a.project.suggestedName ?? '');
  const [category, setCategory] = useState<Department | ''>(a.project.category ?? '');
  const [budget, setBudget] = useState(a.project.budgetUsd?.toString() ?? '');
  const [plannedStart, setPlannedStart] = useState(a.project.plannedStart ?? '');
  const [dueDate, setDueDate] = useState(a.project.dueDate ?? '');
  const [description, setDescription] = useState(
    [a.project.description, a.project.budgetNote && `Budget as written: ${a.project.budgetNote}`]
      .filter(Boolean)
      .join('\n\n'),
  );
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');

  const create = async () => {
    if (!name.trim() || !category) return setProblem('Add a project name and department');
    if (clientId === NEW_CLIENT && !legalName.trim()) return setProblem("Add the client's name");
    const amount = budget.trim() ? Number(budget) : null;
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
      return setProblem('The budget must be a number in USD');
    }
    setProblem('');
    setSaving(true);
    try {
      let client = clientId;
      if (clientId === NEW_CLIENT) {
        const contact = [a.contact.name, a.contact.email && `<${a.contact.email}>`, a.contact.role]
          .filter(Boolean)
          .join(' ');
        const created = await onCreateClient(
          legalName.trim(),
          brandName.trim() || legalName.trim(),
          [contact && `Contact: ${contact}`, a.client.website && `Website: ${a.client.website}`]
            .filter(Boolean)
            .join(' · '),
        );
        if (!created) return;
        client = created.id;
      }
      const project = await onCreateProject({
        name: name.trim(),
        clientId: client,
        category,
        description: description.trim(),
        budgetUsd: amount,
        plannedStart: plannedStart || null,
        dueDate: dueDate || null,
      });
      if (!project) return;
      await onLink(project.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Create project from email" onClose={onClose} wide>
      <div className={styles.manageBody}>
        <p className={styles.muted}>
          Filled in from the email. Check and change anything before creating.
        </p>
        <div className={styles.formRow}>
          <label className={styles.fieldLabel}>
            <span>Client</span>
            <select value={clientId} onChange={e => setClientId(e.target.value)}>
              <option value={NEW_CLIENT}>New client…</option>
              {state.clients.map(c => (
                <option key={c.id} value={c.id}>
                  {c.brandName || c.legalName}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.fieldLabel}>
            <span>Department</span>
            <select value={category} onChange={e => setCategory(e.target.value as Department)}>
              <option value="">Choose…</option>
              {DEPARTMENTS.map(d => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
        </div>
        {clientId === NEW_CLIENT && (
          <div className={styles.formRow}>
            <label className={styles.fieldLabel}>
              <span>Client legal name</span>
              <input value={legalName} onChange={e => setLegalName(e.target.value)} />
            </label>
            <label className={styles.fieldLabel}>
              <span>Brand name</span>
              <input value={brandName} onChange={e => setBrandName(e.target.value)} />
            </label>
          </div>
        )}
        <label className={styles.fieldLabel}>
          <span>Project name</span>
          <input value={name} onChange={e => setName(e.target.value)} />
        </label>
        <div className={styles.formRow}>
          <label className={styles.fieldLabel}>
            <span>Budget (USD)</span>
            <input
              inputMode="decimal"
              value={budget}
              onChange={e => setBudget(e.target.value)}
              placeholder={
                a.project.budgetNote ? `Email says: ${a.project.budgetNote}` : 'Optional'
              }
            />
          </label>
          <div className={styles.formRow}>
            <label className={styles.fieldLabel}>
              <span>Planned start</span>
              <input
                type="date"
                value={plannedStart}
                onChange={e => setPlannedStart(e.target.value)}
              />
            </label>
            <label className={styles.fieldLabel}>
              <span>Due date</span>
              <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
            </label>
          </div>
        </div>
        <label className={styles.fieldLabel}>
          <span>Description</span>
          <textarea rows={4} value={description} onChange={e => setDescription(e.target.value)} />
        </label>
        {problem && (
          <p className={styles.formError} role="alert">
            {problem}
          </p>
        )}
        <div className={styles.formActions}>
          <Button secondary onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={saving} onClick={() => void create()}>
            {saving ? 'Creating…' : 'Create project & link email'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
