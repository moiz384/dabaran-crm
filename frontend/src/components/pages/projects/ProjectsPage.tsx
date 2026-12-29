import { useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { DEPARTMENTS, type CRMState, type Member } from '@dabaran/shared';
import { formatDate } from '@/lib/format';
import { PROJECT_STATUS_FILTERS } from '@/lib/options';
import {
  findClient,
  findMember,
  nextOpenTask,
  projectStatusLabel,
  projectTitle,
} from '@/lib/selectors';
import { Button, Card, EmptyState, PageHeading, Pill } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/**
 * Company-wide project table with search, status and department filters (Figma S02).
 * "Yours" (highlighted) are projects you have tasks on, manage or created; Production people
 * start on their own, and can still see every project.
 */
export function ProjectsPage({
  state,
  actor,
  onProject,
  onNew,
}: {
  state: CRMState;
  actor: Member;
  onProject: (id: string) => void;
  onNew: () => void;
}) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [department, setDepartment] = useState('all');
  const [scope, setScope] = useState<'all' | 'mine'>(actor.role === 'production' ? 'mine' : 'all');
  const myTaskCount = (projectId: string) =>
    state.tasks.filter(
      t => t.projectId === projectId && t.assigneeId === actor.id && t.status !== 'completed',
    ).length;
  const isMine = (p: CRMState['projects'][number]) =>
    p.pmId === actor.id ||
    p.createdBy === actor.id ||
    state.tasks.some(t => t.projectId === p.id && t.assigneeId === actor.id);

  const rows = state.projects.filter(p => {
    const haystack = `${projectTitle(state, p)} ${findMember(state, p.pmId)?.name || ''}`;
    return (
      haystack.toLowerCase().includes(query.toLowerCase()) &&
      (status === 'all' || projectStatusLabel(p) === status) &&
      (department === 'all' || p.category === department) &&
      (scope === 'all' || isMine(p))
    );
  });

  return (
    <>
      <PageHeading
        title="Projects"
        sub="All company projects, ownership and key dates. Budgets are visible to the team."
        action={
          <Button onClick={onNew}>
            <Plus size={16} /> New project
          </Button>
        }
      />

      <div className={styles.filters}>
        <select
          aria-label="Whose projects"
          value={scope}
          onChange={e => setScope(e.target.value as 'all' | 'mine')}
        >
          <option value="mine">Your projects</option>
          <option value="all">All projects</option>
        </select>
        <div className={styles.fieldSearch}>
          <Search size={16} />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search project or client"
          />
        </div>
        <select
          aria-label="Filter by status"
          value={status}
          onChange={e => setStatus(e.target.value)}
        >
          <option value="all">All statuses</option>
          {PROJECT_STATUS_FILTERS.map(s => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          aria-label="Filter by department"
          value={department}
          onChange={e => setDepartment(e.target.value)}
        >
          <option value="all">All departments</option>
          {DEPARTMENTS.map(d => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </div>

      <Card className={styles.tableCard}>
        <div className={styles.tableTop}>
          <h2>{rows.length} projects</h2>
          <small>Received → actual start → due date · No estimated completion percentages</small>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>PROJECT</th>
                <th>PROJECT MANAGER</th>
                <th>RECEIVED</th>
                <th>STARTED</th>
                <th>DUE</th>
                <th>STATUS</th>
                <th>NEXT ACTION</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(p => {
                const label = projectStatusLabel(p);
                const mine = isMine(p);
                const open = myTaskCount(p.id);
                return (
                  <tr
                    key={p.id}
                    className={`${styles.clickRow} ${mine ? styles.myRow : ''}`}
                    onClick={() => onProject(p.id)}
                  >
                    <td>
                      <strong>{findClient(state, p.clientId)?.brandName}</strong>
                      <small>{p.name}</small>
                      {mine && (
                        <span className={styles.mineBadge}>
                          {open ? `Your tasks: ${open}` : 'Yours'}
                        </span>
                      )}
                    </td>
                    <td>
                      {findMember(state, p.pmId)?.name || (
                        <span className={styles.pendingText}>Unassigned</span>
                      )}
                    </td>
                    <td>{formatDate(p.receivedAt)}</td>
                    <td>{formatDate(p.startedAt)}</td>
                    <td>{formatDate(p.dueDate)}</td>
                    <td>
                      <Pill kind={label}>{label}</Pill>
                    </td>
                    <td>{nextOpenTask(state, p.id)?.title || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <EmptyState
            title="No projects found"
            subtitle={
              scope === 'mine'
                ? 'Projects show here once you have a task on them. Pick "All projects" to see every project.'
                : 'Try a different search or filter.'
            }
          />
        )}
      </Card>
    </>
  );
}
