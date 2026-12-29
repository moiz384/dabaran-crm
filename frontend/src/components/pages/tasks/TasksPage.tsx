import { useMemo, useState, type DragEvent } from 'react';
import { CalendarDays, ClipboardCheck, LayoutGrid, List, Plus, Search, Send } from 'lucide-react';
import {
  canSetTaskStatus,
  dueState,
  isTaskReviewer,
  sendsToClient,
  TASK_STATUS_WORDS,
  taskTypeLabel,
  type CRMState,
  type Member,
  type Task,
  type TaskStatus,
} from '@dabaran/shared';
import { formatDate } from '@/lib/format';
import { TASK_STATUS_OPTIONS } from '@/lib/options';
import { findClient, findMember, findProject, taskStatusLabel } from '@/lib/selectors';
import { BOARD_COLUMNS, boardColumn, COLUMN_STATUS, isMyTask, type BoardColumn } from '@/lib/work';
import { Avatar, Button, Card, EmptyState, PageHeading, Pill } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

type DueFilter = 'all' | 'overdue' | 'week' | 'none';
const DUE_FILTERS: { value: DueFilter; label: string }[] = [
  { value: 'all', label: 'Due date: Any' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'week', label: 'Due within 7 days' },
  { value: 'none', label: 'No due date' },
];

const PRIORITY_LABEL = { low: 'Low', medium: 'Normal', high: 'High', urgent: 'Urgent' } as const;

type Queue = 'none' | 'review' | 'client';

/**
 * Tasks (Figma S04 board, P03 / R03 list): search and filters, then a board by status or a
 * table. On the board, dragging a card to another column changes its status.
 * Reviewers get "Needs your review" (work submitted to them) and Senior PMs "Ready for client"
 * (approved work in their department). Production people start on their own tasks.
 */
export function TasksPage({
  state,
  actor,
  onTask,
  onNew,
  onStatus,
}: {
  state: CRMState;
  actor: Member;
  onTask: (id: string) => void;
  onNew: () => void;
  onStatus: (taskId: string, status: TaskStatus) => Promise<unknown>;
}) {
  const [view, setView] = useState<'board' | 'list'>('board');
  const [query, setQuery] = useState('');
  const [projectId, setProjectId] = useState('all');
  const [assignee, setAssignee] = useState(actor.role === 'production' ? 'me' : 'all');
  const [queue, setQueue] = useState<Queue>('none');
  const [due, setDue] = useState<DueFilter>('all');
  const [status, setStatus] = useState('all');
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<BoardColumn | null>(null);

  const queues = useMemo(() => {
    const projectOf = (t: Task) => findProject(state, t.projectId);
    return {
      review: state.tasks.filter(
        t => t.status === 'in_review' && isTaskReviewer(actor, t, projectOf(t)),
      ),
      client: state.tasks.filter(
        t => t.status === 'qa_approved' && sendsToClient(actor, projectOf(t)),
      ),
    };
  }, [state, actor]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const now = new Date();
    if (queue !== 'none') return queues[queue].filter(t => !q || t.title.toLowerCase().includes(q));
    return state.tasks.filter(t => {
      const project = findProject(state, t.projectId);
      const client = project ? findClient(state, project.clientId) : undefined;
      const haystack = `${t.title} ${project?.name ?? ''} ${client?.brandName ?? ''}`.toLowerCase();
      const dueIn = t.dueDate ? (new Date(t.dueDate).getTime() - now.getTime()) / 864e5 : null;
      return (
        (!q || haystack.includes(q)) &&
        (projectId === 'all' || t.projectId === projectId) &&
        (assignee === 'all' ||
          (assignee === 'me' ? isMyTask(t, actor.id) : t.assigneeId === assignee)) &&
        (due === 'all' ||
          (due === 'overdue' && dueState(t.dueDate, t.status, now) === 'overdue') ||
          (due === 'week' &&
            dueIn !== null &&
            dueIn >= -1 &&
            dueIn <= 7 &&
            t.status !== 'completed') ||
          (due === 'none' && !t.dueDate)) &&
        (view === 'board' || status === 'all' || t.status === status)
      );
    });
  }, [state, query, projectId, assignee, due, status, view, actor.id, queue, queues]);

  const draggedTask = dragging ? state.tasks.find(t => t.id === dragging) : undefined;
  /** Can the card being dragged go to this column? */
  const canDrop = (column: BoardColumn) => {
    const next = COLUMN_STATUS[column];
    if (!next || !draggedTask) return Boolean(next);
    return canSetTaskStatus(actor.role, findProject(state, draggedTask.projectId)?.category, next);
  };

  const drop = (column: BoardColumn) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData('text/plain') || dragging;
    setDragging(null);
    const next = COLUMN_STATUS[column];
    const task = state.tasks.find(t => t.id === id);
    if (!task || !next || task.status === next) return;
    if (!canSetTaskStatus(actor.role, findProject(state, task.projectId)?.category, next)) return;
    void onStatus(task.id, next);
  };

  return (
    <>
      <PageHeading
        title="Tasks"
        sub="Plan, assign, and track delivery across your projects."
        action={
          <Button onClick={onNew}>
            <Plus size={16} /> New task
          </Button>
        }
      />

      {(queues.review.length > 0 || queues.client.length > 0 || queue !== 'none') && (
        <div className={styles.reviewQueues} role="group" aria-label="Review lists">
          <button
            type="button"
            aria-pressed={queue === 'review'}
            className={queue === 'review' ? styles.reviewQueueOn : ''}
            onClick={() => setQueue(q => (q === 'review' ? 'none' : 'review'))}
          >
            <ClipboardCheck size={15} /> Needs your review <b>{queues.review.length}</b>
          </button>
          {(queues.client.length > 0 || queue === 'client') && (
            <button
              type="button"
              aria-pressed={queue === 'client'}
              className={queue === 'client' ? styles.reviewQueueOn : ''}
              onClick={() => setQueue(q => (q === 'client' ? 'none' : 'client'))}
            >
              <Send size={15} /> Ready for client <b>{queues.client.length}</b>
            </button>
          )}
          {queue !== 'none' && (
            <span className={styles.muted}>
              {queue === 'review'
                ? 'Work submitted to you. Open a task to approve it or ask for changes.'
                : 'QA approved work in your department, ready to send to the client.'}
            </span>
          )}
        </div>
      )}

      <div className={styles.filters}>
        <div className={styles.fieldSearch}>
          <Search size={16} />
          <input
            placeholder="Search task name or project"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </div>
        <select
          value={projectId}
          onChange={e => setProjectId(e.target.value)}
          aria-label="Filter by project"
        >
          <option value="all">All projects</option>
          {state.projects.map(p => (
            <option key={p.id} value={p.id}>
              {findClient(state, p.clientId)?.brandName ?? ''} · {p.name}
            </option>
          ))}
        </select>
        <select
          value={assignee}
          onChange={e => setAssignee(e.target.value)}
          aria-label="Filter by assignee"
        >
          <option value="all">Assignee: Everyone</option>
          <option value="me">Mine (doing or asked for)</option>
          {state.members.map(m => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <select
          value={due}
          onChange={e => setDue(e.target.value as DueFilter)}
          aria-label="Filter by due date"
        >
          {DUE_FILTERS.map(f => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        {view === 'list' && (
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
        )}
        <div className={styles.segmented} role="group" aria-label="View">
          <button
            type="button"
            aria-pressed={view === 'board'}
            className={view === 'board' ? styles.segmentOn : ''}
            onClick={() => setView('board')}
          >
            <LayoutGrid size={14} /> Board
          </button>
          <button
            type="button"
            aria-pressed={view === 'list'}
            className={view === 'list' ? styles.segmentOn : ''}
            onClick={() => setView('list')}
          >
            <List size={14} /> List
          </button>
        </div>
      </div>

      {view === 'board' ? (
        <div className={styles.board}>
          {BOARD_COLUMNS.map(col => {
            const cards = rows.filter(t => boardColumn(t) === col.id);
            const droppable = canDrop(col.id);
            return (
              <section
                key={col.id}
                className={`${styles.boardColumn} ${over === col.id ? (droppable ? styles.boardDropOk : styles.boardDropNo) : ''}`}
                aria-label={col.label}
                onDragOver={e => {
                  if (!dragging) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = droppable ? 'move' : 'none';
                  setOver(col.id);
                }}
                onDragLeave={() => setOver(o => (o === col.id ? null : o))}
                onDrop={drop(col.id)}
              >
                <header className={styles.boardHead}>
                  <i className={styles[`dot_${col.id}`]} />
                  <h2>{col.label}</h2>
                  <small>{cards.length}</small>
                </header>
                {over === col.id && !droppable && (
                  <p className={styles.boardHint}>
                    {COLUMN_STATUS[col.id]
                      ? "The project's manager reviews this step. Move it to In review instead."
                      : 'Overdue follows the due date. Change the date instead.'}
                  </p>
                )}
                <div className={styles.boardCards}>
                  {cards.map(t => (
                    <TaskCard
                      key={t.id}
                      state={state}
                      task={t}
                      onOpen={() => onTask(t.id)}
                      onDragStart={e => {
                        e.dataTransfer.setData('text/plain', t.id);
                        e.dataTransfer.effectAllowed = 'move';
                        setDragging(t.id);
                      }}
                      onDragEnd={() => {
                        setDragging(null);
                        setOver(null);
                      }}
                    />
                  ))}
                  {!cards.length && <p className={styles.boardEmpty}>No tasks</p>}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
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
                      {taskTypeLabel(t) && (
                        <span className={styles.taskType}>{taskTypeLabel(t)}</span>
                      )}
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
            <EmptyState title="No matching tasks" subtitle="Try changing the filters." />
          )}
        </Card>
      )}
    </>
  );
}

/** One card on the board (Figma S04): title, client, due date, priority, assignee. */
function TaskCard({
  state,
  task,
  onOpen,
  onDragStart,
  onDragEnd,
}: {
  state: CRMState;
  task: Task;
  onOpen: () => void;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
}) {
  const project = findProject(state, task.projectId);
  const client = project ? findClient(state, project.clientId) : undefined;
  const assignee = findMember(state, task.assigneeId);
  const overdue = dueState(task.dueDate, task.status) === 'overdue';
  const type = taskTypeLabel(task);
  // Steps that share a column say which one they are.
  const step =
    task.status === 'blocked' ||
    task.status === 'changes_requested' ||
    task.status === 'sent_to_client'
      ? TASK_STATUS_WORDS[task.status]
      : null;
  return (
    <article className={styles.taskCard} draggable onDragStart={onDragStart} onDragEnd={onDragEnd}>
      <button type="button" className={styles.taskCardOpen} onClick={onOpen}>
        {type && <span className={styles.taskType}>{type}</span>}
        <strong>{task.title}</strong>
        <small>{client?.brandName || client?.legalName || project?.name || '—'}</small>
      </button>
      <footer>
        <span className={overdue ? styles.taskCardLate : undefined}>
          <CalendarDays size={13} /> {task.dueDate ? formatDate(task.dueDate) : 'No date'}
        </span>
        {step && <Pill kind={step}>{step}</Pill>}
        <Pill kind={task.status === 'completed' ? 'Done' : PRIORITY_LABEL[task.priority]}>
          {task.status === 'completed' ? 'Done' : PRIORITY_LABEL[task.priority]}
        </Pill>
        {assignee && (
          <span title={assignee.name}>
            <Avatar name={assignee.name} src={assignee.avatarUrl} size="sm" />
          </span>
        )}
      </footer>
    </article>
  );
}
