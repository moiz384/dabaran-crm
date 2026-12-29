/** Option lists for <select> menus, kept in one place so labels stay consistent. */
import {
  TASK_STATUSES,
  TASK_STATUS_WORDS,
  type Priority,
  type ProjectStatus,
  type TaskStatus,
} from '@dabaran/shared';

export const PROJECT_STATUS_OPTIONS: { value: ProjectStatus; label: string }[] = [
  { value: 'planning', label: 'Planning' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'completed', label: 'Completed' },
];

/** In the order work moves: To do → … → In review → QA approved → Sent to client → Completed. */
export const TASK_STATUS_OPTIONS: { value: TaskStatus; label: string }[] = TASK_STATUSES.map(
  value => ({ value, label: TASK_STATUS_WORDS[value] }),
);

export const PRIORITY_OPTIONS: { value: Priority; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

/** Matches the labels produced by projectStatusLabel() in ./selectors. */
export const PROJECT_STATUS_FILTERS = [
  'Planning',
  'In progress',
  'Overdue',
  'On hold',
  'Completed',
] as const;
