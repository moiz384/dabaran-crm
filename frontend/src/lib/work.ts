/**
 * Read-only views over tasks and projects for the Task board, Calendar and Reports.
 * Everything is derived from CRMState; nothing here changes data.
 */
import { dueState, type CRMState, type Task, type TaskStatus } from '@dabaran/shared';

/**
 * Board columns (Figma S04, plus the review steps). "Overdue" is derived from the due date, not a
 * stored status. "Approved" holds QA approved and Sent to client work.
 */
export type BoardColumn = 'todo' | 'in_progress' | 'overdue' | 'review' | 'approved' | 'completed';
export const BOARD_COLUMNS: { id: BoardColumn; label: string }[] = [
  { id: 'todo', label: 'To do' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'review', label: 'In review' },
  { id: 'approved', label: 'Approved' },
  { id: 'completed', label: 'Completed' },
];

/**
 * Which column a task sits in. Blocked work and work sent back for changes stay under In
 * progress (and say so); work handed over for review is never Overdue.
 */
export function boardColumn(task: Task, now = new Date()): BoardColumn {
  if (task.status === 'completed') return 'completed';
  if (task.status === 'in_review') return 'review';
  if (task.status === 'qa_approved' || task.status === 'sent_to_client') return 'approved';
  if (dueState(task.dueDate, task.status, now) === 'overdue') return 'overdue';
  return task.status === 'todo' ? 'todo' : 'in_progress';
}

/** Dropping a card on a column sets this status (Overdue can't be chosen, it follows the date). */
export const COLUMN_STATUS: Partial<Record<BoardColumn, TaskStatus>> = {
  todo: 'todo',
  in_progress: 'in_progress',
  review: 'in_review',
  approved: 'qa_approved',
  completed: 'completed',
};

/**
 * When a task was last marked completed, from its activity log ("… to Completed" in demo mode,
 * "Status changed to completed" from the database). null when not completed or unknown.
 */
export function completedAt(state: CRMState, task: Task): string | null {
  if (task.status !== 'completed') return null;
  const done = state.activities
    .filter(
      a => a.taskId === task.id && a.type === 'status_changed' && /completed\s*$/i.test(a.message),
    )
    .map(a => a.createdAt)
    .sort();
  return done[done.length - 1] ?? null;
}

/** A task is "mine" when I'm doing it or I asked for it. */
export const isMyTask = (task: Task, memberId: string) =>
  task.assigneeId === memberId || task.createdBy === memberId;

/** YYYY-MM-DD in the viewer's time zone. */
export const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Monday of the week containing `d` (local time), at midnight. */
export function weekStart(d: Date): Date {
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}
