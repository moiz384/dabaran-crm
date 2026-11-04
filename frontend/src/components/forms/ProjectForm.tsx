import { useState } from 'react';
import { BriefcaseBusiness, ReceiptText } from 'lucide-react';
import { canSelectPM, DEPARTMENTS, formatStatus, type Department } from '@dabaran/shared';
import { findMember, projectManagers } from '@/lib/selectors';
import type { CRMController } from '@/lib/useCRM';
import { Button, Modal } from '@/components/ui';
import styles from '@/styles/CRM.module.css';
import { ClientTypeahead } from './ClientTypeahead';
import { DuplicateWarning } from './DuplicateWarning';

/**
 * "Create project" modal (Figma W01–W08).
 * - Any role can create a project.
 * - Production cannot pick a PM; Senior PMs get notified to assign one instead.
 * - Similar projects for the same client trigger a duplicate warning first.
 */
export function ProjectForm({ store, onClose }: { store: CRMController; onClose: () => void }) {
  const { state, actorId, createProjectAction } = store;
  const actor = findMember(state, actorId)!;
  const mayPickPM = canSelectPM(actor.role);

  const [name, setName] = useState('');
  const [clientId, setClientId] = useState('');
  const [department, setDepartment] = useState<Department>('PPC');
  const [pmId, setPMId] = useState('');
  const [budget, setBudget] = useState('');
  const [plannedStart, setPlannedStart] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [description, setDescription] = useState('');
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [saving, setSaving] = useState(false);

  const similarProjects = () => store.duplicates.projects(name, clientId);

  async function save(skipDuplicateCheck = false) {
    if (!clientId) {
      store.setError('Select a client from the search results');
      return;
    }
    if (!skipDuplicateCheck && similarProjects().length) {
      setShowDuplicates(true);
      return;
    }
    setSaving(true);
    const project = await createProjectAction({
      name,
      clientId,
      category: department,
      pmId: mayPickPM ? pmId || null : null,
      budgetUsd: budget.trim() ? Number(budget) : null,
      plannedStart: plannedStart || null,
      dueDate: dueDate || null,
      description,
    });
    setSaving(false);
    if (project) onClose();
  }

  return (
    <Modal title="Create project" onClose={onClose} wide>
      <form
        className={styles.formLayout}
        onSubmit={e => {
          e.preventDefault();
          void save();
        }}
      >
        {/* ── Main column: project information ── */}
        <div className={styles.formMain}>
          <h3>Project information</h3>
          <p className={styles.muted}>
            All team members can create projects. Required fields are marked *.
          </p>

          <label className={styles.fieldLabel}>
            Project name *
            <input
              required
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Paramount Limo — Website Redesign"
            />
          </label>

          <ClientTypeahead clients={state.clients} onSelect={setClientId} />

          <div className={styles.formRow}>
            <label className={styles.fieldLabel}>
              Department / project type *
              <select
                value={department}
                onChange={e => setDepartment(e.target.value as Department)}
              >
                {DEPARTMENTS.map(d => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
            <label className={styles.fieldLabel}>
              Project Manager
              <select disabled={!mayPickPM} value={pmId} onChange={e => setPMId(e.target.value)}>
                <option value="">Assign later</option>
                {projectManagers(state).map(m => (
                  <option value={m.id} key={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              {!mayPickPM && (
                <small className={styles.helperWarning}>
                  All Senior PMs will be notified to assign a PM after creation.
                </small>
              )}
            </label>
          </div>

          <div className={styles.formRow}>
            <label className={styles.fieldLabel}>
              Planned start (optional)
              <input
                type="date"
                value={plannedStart}
                onChange={e => setPlannedStart(e.target.value)}
              />
            </label>
            <label className={styles.fieldLabel}>
              Due date (optional)
              <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
            </label>
          </div>

          <label className={styles.fieldLabel}>
            Description
            <textarea
              rows={4}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Describe the project and expected delivery."
            />
          </label>
          <p className={styles.muted}>
            Received is recorded automatically. Actual start is recorded when work begins.
          </p>
        </div>

        {/* ── Side column: budget + source ── */}
        <aside className={styles.formAside}>
          <h3>Project budget</h3>
          <p className={styles.muted}>Optional. Production can leave this blank.</p>
          <div className={styles.moneyInput}>
            <span>$ USD</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={budget}
              onChange={e => setBudget(e.target.value)}
              placeholder="0.00"
            />
          </div>
          <h4>Project source</h4>
          <div className={styles.sourceTag}>
            <BriefcaseBusiness size={17} /> Manual project
          </div>
          <div className={styles.integrationNote}>
            <ReceiptText size={20} />
            <strong>payment.dabaran.com</strong>
            <p>
              Verified paid orders will prefill payment information once this integration is
              connected.
            </p>
          </div>
        </aside>

        <div className={styles.formActions}>
          <Button secondary onClick={onClose}>
            Cancel
          </Button>
          <button type="submit" className={styles.btnPrimary} disabled={saving}>
            {saving ? 'Creating…' : 'Create project'}
          </button>
        </div>
      </form>

      {showDuplicates && (
        <DuplicateWarning
          title="Similar project found"
          message="Before creating another record, review the existing project for this client."
          matches={similarProjects().map(p => ({
            id: p.id,
            name: p.name,
            detail: `${findMember(state, p.pmId)?.name || 'Awaiting PM'} · ${formatStatus(p.status)}`,
          }))}
          backLabel="Back to edit"
          onBack={() => setShowDuplicates(false)}
          onCreateAnyway={() => void save(true)}
        />
      )}
    </Modal>
  );
}
