import { ArrowUpRight } from 'lucide-react';
import { canAssignPendingPM, type CRMState, type Member } from '@dabaran/shared';
import { formatDate } from '@/lib/format';
import { findMember, projectTitle } from '@/lib/selectors';
import { Button, Card, CardHeader, EmptyState, PageHeading, Pill } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/**
 * Queue of projects that have no Project Manager yet (Figma W09).
 * Only Admin and Senior PM can see and act on it.
 */
export function AssignmentsPage({
  state,
  actor,
  onAssign,
  onProject,
}: {
  state: CRMState;
  actor: Member;
  onAssign: (projectId: string) => void;
  onProject: (projectId: string) => void;
}) {
  if (!canAssignPendingPM(actor.role)) {
    return (
      <EmptyState
        title="Not authorized"
        subtitle="Senior PM and Admin manage the assignment queue."
      />
    );
  }

  const unassigned = state.projects.filter(p => p.pmId === null);

  return (
    <>
      <PageHeading
        title="Project Manager assignments"
        sub="Production can submit projects. Any Senior PM can assign a PM; the request then resolves for everyone."
      />
      <Card>
        <CardHeader>
          <h2>Projects awaiting a PM</h2>
          <Pill kind="Planning">{unassigned.length} pending</Pill>
        </CardHeader>
        {unassigned.length ? (
          unassigned.map(p => (
            <div key={p.id} className={styles.assignmentRow}>
              <div>
                <strong>{projectTitle(state, p)}</strong>
                <small>
                  Created by {findMember(state, p.createdBy)?.name} · Received{' '}
                  {formatDate(p.receivedAt)} · {p.category}
                </small>
              </div>
              <Button onClick={() => onAssign(p.id)}>Assign PM</Button>
              <button
                onClick={() => onProject(p.id)}
                className={styles.iconButton}
                aria-label="View project"
              >
                <ArrowUpRight size={17} />
              </button>
            </div>
          ))
        ) : (
          <EmptyState
            title="Nothing awaiting assignment"
            subtitle="All incoming projects have a Project Manager."
          />
        )}
      </Card>
    </>
  );
}
