import { useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import type { CRMState } from '@dabaran/shared';
import { formatDate } from '@/lib/format';
import {
  findMember,
  nextOpenTask,
  projectManagers,
  projectNeedsAttention,
  projectStatusLabel,
  projectTitle,
} from '@/lib/selectors';
import { Avatar, Card, CardHeader, EmptyState, Pill } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/**
 * Admin / Senior PM / PM dashboard body (Figma S01):
 * PM roster on the left, the selected PM's projects on the right.
 */
export function PMPortfolio({
  state,
  activePM,
  onSelectPM,
  onProject,
}: {
  state: CRMState;
  activePM: string | null;
  onSelectPM: (id: string) => void;
  onProject: (id: string) => void;
}) {
  const [find, setFind] = useState('');
  const roster = projectManagers(state).filter(pm =>
    pm.name.toLowerCase().includes(find.toLowerCase()),
  );

  const selected = findMember(state, activePM);
  const projects = state.projects.filter(p => p.pmId === activePM);
  const openTasks = state.tasks.filter(
    t => projects.some(p => p.id === t.projectId) && t.status !== 'completed',
  );

  return (
    <div className={styles.dashboardColumns}>
      {/* ── Left: PM roster ── */}
      <Card className={styles.pmRoster}>
        <CardHeader>
          <div>
            <h2>Project Managers</h2>
            <span>All PMs · Select to inspect their portfolio</span>
          </div>
        </CardHeader>
        <div className={styles.fieldSearch}>
          <Search size={15} />
          <input value={find} placeholder="Find a PM" onChange={e => setFind(e.target.value)} />
        </div>
        <div className={styles.pmRosterList}>
          {roster.map(pm => {
            const pmProjects = state.projects.filter(p => p.pmId === pm.id);
            const attention = pmProjects.filter(projectNeedsAttention).length;
            return (
              <button
                key={pm.id}
                className={`${styles.pmRosterItem} ${pm.id === activePM ? styles.pmRosterSelected : ''}`}
                onClick={() => onSelectPM(pm.id)}
              >
                <Avatar name={pm.name} src={pm.avatarUrl} />
                <div>
                  <strong>{pm.name}</strong>
                  <small>
                    {pmProjects.length} projects ·{' '}
                    {attention ? `${attention} need attention` : 'On track'}
                  </small>
                </div>
                <ChevronRight size={16} />
              </button>
            );
          })}
        </div>
      </Card>

      {/* ── Right: selected PM's projects ── */}
      <Card className={styles.pmOverview}>
        <CardHeader>
          <div>
            <h2>{selected?.name || 'Project Manager'}'s projects</h2>
            <span>
              {projects.length} projects · {openTasks.length} open tasks
            </span>
          </div>
          <Pill kind="In progress">Selected PM</Pill>
        </CardHeader>
        {projects.length ? (
          projects.map(p => (
            <button key={p.id} className={styles.pmProjectRow} onClick={() => onProject(p.id)}>
              <div className={styles.pmProjectTop}>
                <strong>{projectTitle(state, p)}</strong>
                <Pill kind={projectStatusLabel(p)}>{projectStatusLabel(p)}</Pill>
              </div>
              <small>
                Received {formatDate(p.receivedAt)} · Started {formatDate(p.startedAt)} · Due{' '}
                {formatDate(p.dueDate)}
              </small>
              <div className={styles.pmProjectBottom}>
                Next: {nextOpenTask(state, p.id)?.title || 'No pending tasks'}
                <ChevronRight size={16} />
              </div>
            </button>
          ))
        ) : (
          <EmptyState
            title="No projects assigned"
            subtitle="Choose another PM or create a new project."
          />
        )}
      </Card>
    </div>
  );
}
