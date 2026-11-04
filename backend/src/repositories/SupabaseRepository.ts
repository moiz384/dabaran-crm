/**
 * Live repository backed by Supabase (PostgreSQL).
 *
 * The client is created with the signed-in user's own access token, so every query runs
 * AS THAT USER: Row Level Security, triggers and the assign_pending_project_pm function in
 * supabase/migrations still enforce permissions. The API adds input validation on top.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  canSelectPM,
  validateClientInput,
  validateProjectInput,
  validateTaskInput,
  type Activity,
  type AssignPMResponse,
  type Client,
  type ClientInput,
  type CRMState,
  type Member,
  type Notice,
  type Payment,
  type Project,
  type ProjectInput,
  type Role,
  type Task,
  type TaskInput,
  type TaskStatus,
} from '@dabaran/shared';
import type { CRMRepository } from './CRMRepository';

type Row = Record<string, any>;

// ─── Database row → shared type mappers ─────────────────────────────────────

const toMember = (r: Row): Member => ({
  id: r.id,
  name: r.display_name,
  role: r.role,
  department: r.department || undefined,
});

const toClient = (r: Row): Client => ({
  id: r.id,
  legalName: r.legal_name,
  brandName: r.brand_name,
  summary: r.summary,
});

const toProject = (r: Row): Project => ({
  id: r.id,
  name: r.name,
  clientId: r.client_id,
  category: r.category,
  description: r.description || '',
  budgetUsd: r.budget_usd === null ? null : Number(r.budget_usd),
  pmId: r.pm_id,
  createdBy: r.created_by,
  status: r.status,
  receivedAt: r.received_at,
  plannedStart: r.planned_start,
  startedAt: r.started_at,
  dueDate: r.due_date,
  assignedBy: r.assigned_by,
  assignedAt: r.assigned_at,
  source: r.source,
  portalPaymentId: r.portal_payment_id,
});

const toTask = (r: Row): Task => ({
  id: r.id,
  title: r.title,
  projectId: r.project_id,
  assigneeId: r.assignee_id,
  createdBy: r.created_by,
  requestedBy: r.requested_by || '',
  purpose: r.purpose || '',
  description: r.description || '',
  status: r.status,
  priority: r.priority,
  receivedAt: r.received_at,
  plannedStart: r.planned_start,
  startedAt: r.started_at,
  dueDate: r.due_date,
});

const toActivity = (r: Row): Activity => ({
  id: r.id,
  taskId: r.task_id,
  actorId: r.actor_id,
  type: r.kind,
  message: r.message,
  createdAt: r.created_at,
});

const toNotice = (r: Row): Notice => ({
  id: r.id,
  recipientId: r.recipient_id,
  type: r.type,
  title: r.title,
  message: r.message,
  targetId: r.target_id,
  createdAt: r.created_at,
  readAt: r.read_at,
  resolvedAt: r.resolved_at,
});

const toPayment = (r: Row): Payment => ({
  id: r.id,
  externalId: r.external_payment_id,
  clientId: r.client_id,
  projectId: r.project_id,
  amount: Number(r.amount),
  currency: r.currency,
  billing: r.billing,
  occurredAt: r.occurred_at,
});

/** Supabase returns `{ data, error }` instead of throwing; this turns errors into exceptions. */
function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

// ─── Repository ─────────────────────────────────────────────────────────────

export class SupabaseRepository implements CRMRepository {
  constructor(
    private readonly db: SupabaseClient,
    readonly actorId: string,
  ) {}

  private async actorRole(): Promise<Role> {
    const row = check(
      await this.db.from('profiles').select('role').eq('id', this.actorId).single(),
    );
    return (row as Row).role;
  }

  async loadWorkspace(): Promise<CRMState> {
    const [profiles, clients, projects, tasks, activities, notices, payments] = await Promise.all([
      this.db.from('profiles').select('*').eq('is_active', true),
      this.db.from('clients').select('*').order('created_at', { ascending: false }),
      this.db.from('projects').select('*').order('received_at', { ascending: false }),
      this.db.from('tasks').select('*').order('received_at', { ascending: false }),
      this.db.from('task_activity').select('*').order('created_at', { ascending: false }),
      this.db
        .from('notifications')
        .select('*')
        .eq('recipient_id', this.actorId)
        .order('created_at', { ascending: false }),
      this.db.from('payments').select('*').order('occurred_at', { ascending: false }),
    ]);
    return {
      members: (check(profiles) || []).map(toMember),
      clients: (check(clients) || []).map(toClient),
      projects: (check(projects) || []).map(toProject),
      tasks: (check(tasks) || []).map(toTask),
      activities: (check(activities) || []).map(toActivity),
      notices: (check(notices) || []).map(toNotice),
      payments: (check(payments) || []).map(toPayment),
    };
  }

  async createProject(input: ProjectInput): Promise<Project> {
    validateProjectInput(input);
    // Production may not pick a PM; Senior PMs are notified by a database trigger instead.
    const pmId = canSelectPM(await this.actorRole()) ? input.pmId || null : null;
    const row = check(
      await this.db
        .from('projects')
        .insert({
          name: input.name.trim(),
          client_id: input.clientId,
          category: input.category,
          description: input.description || '',
          budget_usd: input.budgetUsd ?? null,
          pm_id: pmId,
          planned_start: input.plannedStart || null,
          due_date: input.dueDate || null,
        })
        .select()
        .single(),
    );
    return toProject(row);
  }

  async assignProjectManager(projectId: string, pmId: string): Promise<AssignPMResponse> {
    // The SQL function locks the project row so two Senior PMs can't both assign.
    const result = check(
      await this.db.rpc('assign_pending_project_pm', { p_project_id: projectId, p_pm_id: pmId }),
    ) as { status: 'assigned' | 'already_assigned'; assigned_by?: string; assigned_to?: string };
    return result.status === 'already_assigned'
      ? {
          status: 'already_assigned',
          assignedByName: result.assigned_by ?? null,
          assignedToName: result.assigned_to ?? null,
        }
      : { status: 'assigned', assignedByName: null, assignedToName: null };
  }

  async createTask(input: TaskInput): Promise<Task> {
    validateTaskInput(input);
    const row = check(
      await this.db
        .from('tasks')
        .insert({
          title: input.title.trim(),
          project_id: input.projectId,
          assignee_id: input.assigneeId,
          requested_by: input.requestedBy || '',
          purpose: input.purpose || '',
          description: input.description || '',
          priority: input.priority || 'medium',
          planned_start: input.plannedStart || null,
          due_date: input.dueDate || null,
        })
        .select()
        .single(),
    );
    return toTask(row);
  }

  async addTaskActivity(taskId: string, message: string, status?: TaskStatus): Promise<void> {
    if (!status && !message.trim()) throw new Error('Add a comment');
    if (status) {
      check(await this.db.from('tasks').update({ status }).eq('id', taskId));
    }
    if (message.trim()) {
      check(
        await this.db.from('task_activity').insert({
          task_id: taskId,
          actor_id: this.actorId,
          kind: 'comment',
          message: message.trim(),
        }),
      );
    }
  }

  async createClient(input: ClientInput): Promise<Client> {
    validateClientInput(input);
    const row = check(
      await this.db
        .from('clients')
        .insert({
          legal_name: input.legalName,
          brand_name: input.brandName,
          summary: input.summary,
          created_by: this.actorId,
        })
        .select()
        .single(),
    );
    return toClient(row);
  }

  async markAllNotificationsRead(): Promise<void> {
    check(
      await this.db
        .from('notifications')
        .update({ read_at: new Date().toISOString() })
        .eq('recipient_id', this.actorId)
        .is('read_at', null),
    );
  }
}
