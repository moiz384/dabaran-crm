import { ChevronRight } from 'lucide-react';
import type { CRMState, Member } from '@dabaran/shared';
import { formatDate } from '@/lib/format';
import { findMember, findProject, taskStatusLabel } from '@/lib/selectors';
import { Card, CardHeader, EmptyState, Pill } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/** Production dashboard body: "On my desk" and "Tasks I delegated". */
export function ProductionWorkload({
  state,
  actor,
  onTask,
}: {
  state: CRMState;
  actor: Member;
  onTask: (id: string) => void;
}) {
  const myTasks = state.tasks.filter(t => t.assigneeId === actor.id);
  const delegated = state.tasks.filter(t => t.createdBy === actor.id && t.assigneeId !== actor.id);

  return (
    <div className={styles.dashboardColumns}>
      <Card>
        <CardHeader>
          <h2>On my desk</h2>
          <span>{myTasks.length} assigned tasks</span>
        </CardHeader>
        {myTasks.map(t => (
          <button className={styles.taskRowCompact} key={t.id} onClick={() => onTask(t.id)}>
            <div>
              <strong>{t.title}</strong>
              <small>
                {findProject(state, t.projectId)?.name} · Due {formatDate(t.dueDate)}
              </small>
            </div>
            <Pill kind={taskStatusLabel(t)}>{taskStatusLabel(t)}</Pill>
            <ChevronRight size={16} />
          </button>
        ))}
      </Card>

      <Card>
        <CardHeader>
          <h2>Tasks I delegated</h2>
          <span>Follow teammates</span>
        </CardHeader>
        {delegated.length ? (
          delegated.map(t => (
            <button className={styles.taskRowCompact} key={t.id} onClick={() => onTask(t.id)}>
              <div>
                <strong>{t.title}</strong>
                <small>Assigned to {findMember(state, t.assigneeId)?.name}</small>
              </div>
              <Pill kind={taskStatusLabel(t)}>{taskStatusLabel(t)}</Pill>
            </button>
          ))
        ) : (
          <EmptyState
            title="Nothing delegated yet"
            subtitle="Tasks you assign to others will appear here."
          />
        )}
      </Card>
    </div>
  );
}
