import { AlertCircle, ChevronRight, Plus } from 'lucide-react';
import { canAssignPendingPM, type CRMState, type Member } from '@dabaran/shared';
import { Button, PageHeading, Stat } from '@/components/ui';
import styles from '@/styles/CRM.module.css';
import { dashboardHeading, dashboardStats } from './dashboardStats';
import { PMPortfolio } from './PMPortfolio';
import { ProductionWorkload } from './ProductionWorkload';

/**
 * Overview page. Content depends on role:
 * - Production → own tasks + delegated tasks
 * - Everyone else → PM roster + selected PM's portfolio
 */
export function DashboardPage({
  state,
  actor,
  activePM,
  onSelectPM,
  onProject,
  onTask,
  onOpenAssignments,
  onNewProject,
}: {
  state: CRMState;
  actor: Member;
  activePM: string | null;
  onSelectPM: (id: string) => void;
  onProject: (id: string) => void;
  onTask: (id: string) => void;
  onOpenAssignments: () => void;
  onNewProject: () => void;
}) {
  const { title, sub } = dashboardHeading(actor);
  const stats = dashboardStats(state, actor);
  const awaitingPM = state.projects.filter(p => !p.pmId).length;

  return (
    <>
      <PageHeading
        title={title}
        sub={sub}
        action={
          <Button onClick={onNewProject}>
            <Plus size={16} /> New project
          </Button>
        }
      />

      <div className={styles.statGrid}>
        {stats.map(stat => (
          <Stat key={stat.label} {...stat} />
        ))}
      </div>

      {actor.role === 'production' ? (
        <ProductionWorkload state={state} actor={actor} onTask={onTask} />
      ) : (
        <PMPortfolio
          state={state}
          activePM={activePM}
          onSelectPM={onSelectPM}
          onProject={onProject}
        />
      )}

      {canAssignPendingPM(actor.role) && awaitingPM > 0 && (
        <button className={styles.nudge} onClick={onOpenAssignments}>
          <AlertCircle size={18} />
          <span>
            <strong>
              {awaitingPM} project{awaitingPM > 1 ? 's' : ''} waiting for PM assignment.
            </strong>{' '}
            Senior PMs can assign a manager; the request resolves for everyone.
          </span>
          <ChevronRight size={17} />
        </button>
      )}
    </>
  );
}
