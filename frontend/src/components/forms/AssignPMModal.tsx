import { useState, type FormEvent } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { AssignPMResponse } from '@dabaran/shared';
import { findMember, findProject, projectManagers, projectTitle } from '@/lib/selectors';
import type { CRMController } from '@/lib/useCRM';
import { Button, Modal } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/** Turn the assignment result into the message shown in the modal. */
function outcomeMessage(outcome: AssignPMResponse): string {
  if (outcome.status === 'assigned') {
    return 'Project Manager assigned. This request is now resolved for all Senior PMs.';
  }
  return `Already assigned by ${outcome.assignedByName || 'another Senior PM'} to ${
    outcome.assignedToName || 'a PM'
  }. No duplicate assignment occurred.`;
}

/**
 * Senior PM / Admin picks a PM for an unassigned project (Figma W10–W12).
 * If another Senior PM got there first, the modal says who assigned whom instead.
 */
export function AssignPMModal({
  store,
  projectId,
  onClose,
}: {
  store: CRMController;
  projectId: string;
  onClose: () => void;
}) {
  const { state, assignPMAction } = store;
  const project = findProject(state, projectId);
  const [pmId, setPmId] = useState(projectManagers(state)[0]?.id || '');
  const [result, setResult] = useState('');

  if (!project) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const outcome = await assignPMAction(projectId, pmId);
    if (outcome) setResult(outcomeMessage(outcome));
  }

  return (
    <Modal title="Assign Project Manager" onClose={onClose}>
      <form onSubmit={e => void submit(e)} className={styles.simpleForm}>
        <h3>{projectTitle(state, project)}</h3>
        <p className={styles.muted}>
          Created by {findMember(state, project.createdBy)?.name}. All Senior PMs are notified while
          the PM is unassigned.
        </p>

        {result ? (
          <div className={styles.successBanner}>
            <CheckCircle2 size={18} />
            {result}
          </div>
        ) : (
          <label className={styles.fieldLabel}>
            Select PM *
            <select value={pmId} onChange={e => setPmId(e.target.value)}>
              {projectManagers(state).map(m => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className={styles.formActions}>
          {!result && (
            <button className={styles.btnPrimary} type="submit">
              Confirm assignment
            </button>
          )}
          <Button secondary onClick={onClose}>
            {result ? 'Done' : 'Cancel'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
