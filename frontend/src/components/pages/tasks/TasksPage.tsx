import { useState } from 'react';
import { Plus, Search } from 'lucide-react';
import type { CRMState } from '@dabaran/shared';
import { formatDate } from '@/lib/format';
import { TASK_STATUS_OPTIONS } from '@/lib/options';
import { findMember, findProject, taskStatusLabel } from '@/lib/selectors';
import { Button, Card, EmptyState, PageHeading, Pill } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/** Task table with search and status filter (Figma P03 / R03). */
export function TasksPage({
  state,
  onTask,
  onNew,
}: {
  state: CRMState;
  onTask: (id: string) => void;
  onNew: () => void;
}) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');

  const rows = state.tasks.filter(t => {
    const haystack = `${t.title} ${findProject(state, t.projectId)?.name}`;
    return (
      haystack.toLowerCase().includes(query.toLowerCase()) &&
      (status === 'all' || t.status === status)
    );
  });

  return (
    <>
      <PageHeading
        title="My Tasks"
        sub="See what arrived, when work started, its due date and who owns it."
        action={
          <Button onClick={onNew}>
            <Plus size={16} /> Create task
          </Button>
        }
      />

      <div className={styles.filters}>
        <div className={styles.fieldSearch}>
          <Search size={16} />
          <input
            placeholder="Search tasks"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </div>
        <select
          value={status}
          onChange={e => setStatus(e.target.value)}
          aria-label="Filter task status"
        >
          <option value="all">All statuses</option>
          {TASK_STATUS_OPTIONS.map(o => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      <Card className={styles.tableCard}>
        <div className={styles.tableTop}>
          <h2>Task list</h2>
          <small>No checklists or percentage-based progress</small>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>TASK</th>
                <th>PROJECT</th>
                <th>ASSIGNEE</th>
                <th>RECEIVED</th>
                <th>STARTED</th>
                <th>DUE</th>
                <th>STATUS</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(t => (
                <tr key={t.id} className={styles.clickRow} onClick={() => onTask(t.id)}>
                  <td>
                    <strong>{t.title}</strong>
                  </td>
                  <td>{findProject(state, t.projectId)?.name}</td>
                  <td>{findMember(state, t.assigneeId)?.name}</td>
                  <td>{formatDate(t.receivedAt)}</td>
                  <td>{formatDate(t.startedAt)}</td>
                  <td>{formatDate(t.dueDate)}</td>
                  <td>
                    <Pill kind={taskStatusLabel(t)}>{taskStatusLabel(t)}</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <EmptyState title="No matching tasks" subtitle="Try changing the status filter." />
        )}
      </Card>
    </>
  );
}
