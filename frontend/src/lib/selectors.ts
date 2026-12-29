/**
 * Read-only lookups and derived labels over CRMState.
 * Business rules (who may do what, how records change) live in ./domain.ts;
 * this file only answers "what should the UI show?".
 */
import { formatDate } from './format';
import {
  ROLE_LABEL,
  TASK_STATUS_WORDS,
  dueState,
  formatStatus,
  type CRMState,
  type Member,
  type Notice,
  type Project,
  type Task,
} from '@dabaran/shared';

// ─── Lookups ────────────────────────────────────────────────────────────────

export const findMember = (state: CRMState, id: string | null) =>
  state.members.find(member => member.id === id);

export const findClient = (state: CRMState, id: string) =>
  state.clients.find(client => client.id === id);

export const findProject = (state: CRMState, id: string) =>
  state.projects.find(project => project.id === id);

export const projectManagers = (state: CRMState) =>
  state.members.filter(member => member.role === 'pm');

/** First task on the project that is not completed — shown as the project's "next action". */
export const nextOpenTask = (state: CRMState, projectId: string) =>
  state.tasks.find(task => task.projectId === projectId && task.status !== 'completed');

/** Notifications for this member that have not been resolved (read or unread). */
export const activeNoticesFor = (state: CRMState, memberId: string): Notice[] =>
  state.notices.filter(notice => notice.recipientId === memberId && !notice.resolvedAt);

// ─── Labels ─────────────────────────────────────────────────────────────────

export const roleLabel = (member: Member | null | undefined) =>
  member ? ROLE_LABEL[member.role] : '';

/** "Brand · Project name" */
export function projectTitle(state: CRMState, project: Project): string {
  const client = findClient(state, project.clientId);
  return `${client?.brandName || client?.legalName || 'Client'} · ${project.name}`;
}

/** Status shown on project pills. Overdue is derived from the due date, never stored. */
export function projectStatusLabel(project: Project): string {
  if (project.status === 'completed') return 'Completed';
  if (project.status === 'on_hold') return 'On hold';
  if (project.status === 'planning') return 'Planning';
  if (dueState(project.dueDate, project.status) === 'overdue') return 'Overdue';
  return 'In progress';
}

/** Status shown on task pills (Overdue only while the work is still with the assignee). */
export function taskStatusLabel(task: Task): string {
  if (task.status === 'blocked' || task.status === 'changes_requested')
    return TASK_STATUS_WORDS[task.status];
  if (dueState(task.dueDate, task.status) === 'overdue') return 'Overdue';
  return TASK_STATUS_WORDS[task.status] ?? formatStatus(task.status);
}

/** A project "needs attention" when it is overdue or on hold. */
export const projectNeedsAttention = (project: Project) =>
  projectStatusLabel(project) === 'Overdue' || project.status === 'on_hold';

// ─── Dashboard ──────────────────────────────────────────────────────────────

/**
 * Which PM's portfolio the dashboard shows:
 * the explicitly selected PM → the signed-in PM → the first PM on the roster.
 */
export function resolveActivePM(
  state: CRMState,
  actor: Member,
  selectedPM: string | null,
): string | null {
  if (selectedPM && state.members.some(m => m.id === selectedPM && m.role === 'pm')) {
    return selectedPM;
  }
  if (actor.role === 'pm') return actor.id;
  return projectManagers(state)[0]?.id || null;
}

/** "Ayra Khan · 18 Dec 2026" for a record's last edit, or "Not edited yet". */
export function lastEdited(
  state: CRMState,
  record: { updatedBy?: string | null; updatedAt?: string | null },
): string {
  if (!record.updatedAt) return 'Not edited yet';
  const who = findMember(state, record.updatedBy ?? null)?.name ?? 'A former teammate';
  return `${who} · ${formatDate(record.updatedAt)}`;
}
