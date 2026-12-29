/**
 * Live repository backed by Supabase (PostgreSQL).
 *
 * The client is created with the signed-in user's own access token, so every query runs
 * AS THAT USER: Row Level Security, triggers and the assign_pending_project_pm function in
 * supabase/migrations still enforce permissions. The API adds input validation on top.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError } from '../http/errors';
import { sanitizeReceivedHtml } from '../mail/sanitize';
import {
  canManageStaff,
  canReassignProjectPM,
  canSelectPM,
  htmlToText,
  suggestAccountLinks,
  validateClientUpdate,
  validateProjectUpdate,
  validateTaskUpdate,
  type ClientUpdate,
  type ProjectUpdate,
  type TaskUpdate,
  validateClientInput,
  validateMemberUpdate,
  validateProjectInput,
  validateTaskInput,
  type Activity,
  type AssignPMResponse,
  type AuditEntry,
  type AvatarContentType,
  type Client,
  type ClientInput,
  type ComposeInput,
  type CRMState,
  type EmailMessage,
  type InboxResponse,
  type Mailbox,
  type MailboxAccessLevel,
  type MailboxAccessResponse,
  type Member,
  type MemberUpdate,
  type PeopleResponse,
  type Notice,
  type Payment,
  type Project,
  type ProjectInput,
  type ReplyInput,
  type Role,
  type StaffRecord,
  type Task,
  type TaskInput,
  type TaskStatus,
  type ThreadAction,
  type EmailTag,
  type TagColor,
  type ThreadResponse,
  type ThreadSummary,
  type TaskFile,
} from '@dabaran/shared';
import type { CRMRepository, NewTaskFile } from './CRMRepository';

type Row = Record<string, any>;

// ─── Database row → shared type mappers ─────────────────────────────────────

const toMember = (r: Row): Member => ({
  id: r.id,
  name: r.display_name,
  role: r.role,
  department: r.department || undefined,
  email: r.email || undefined,
  jobTitle: r.job_title || undefined,
  managedByGoogle: r.managed_by_google === true,
  avatarUrl: r.avatar_url ?? null,
  emailAlerts: r.email_alerts !== false,
});

/** Supabase Storage bucket for profile photos; each user owns the folder named by their id. */
const AVATAR_BUCKET = 'avatars';
const AVATAR_EXTENSION: Record<AvatarContentType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const toClient = (r: Row): Client => ({
  id: r.id,
  legalName: r.legal_name,
  brandName: r.brand_name,
  summary: r.summary,
  createdBy: r.created_by ?? null,
  updatedBy: r.updated_by ?? null,
  updatedAt: r.updated_at ?? null,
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
  updatedBy: r.updated_by ?? null,
  updatedAt: r.updated_at ?? null,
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
  taskType: r.task_type ?? null,
  taskSubtype: r.task_subtype ?? null,
});

const toTaskFile = (r: Row): TaskFile => ({
  id: r.id,
  taskId: r.task_id,
  kind: r.kind,
  name: r.name,
  url: r.url,
  driveFileId: r.drive_file_id ?? null,
  mimeType: r.mime_type ?? null,
  sizeBytes: r.size_bytes == null ? null : Number(r.size_bytes),
  addedBy: r.added_by,
  createdAt: r.created_at,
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

const toMailbox = (r: Row): Mailbox => ({
  id: r.id,
  address: r.address,
  displayName: r.display_name || r.address,
  kind: r.kind,
  status: r.connection_status,
  canRead: r.can_read === true,
  canSend: r.can_send === true,
  canEmailClients: r.can_email_clients === true,
  lastSyncedAt: r.last_synced_at ?? null,
});

const toThread = (r: Row): ThreadSummary => ({
  id: r.id,
  subject: r.subject || '(no subject)',
  snippet: r.snippet || '',
  from: { name: r.from_name || '', email: r.from_address || '' },
  participants: r.participants ?? [],
  lastMessageAt: r.last_message_at,
  messageCount: r.message_count ?? 0,
  unread: r.is_unread === true,
  hasAttachments: r.has_attachments === true,
  projectId: r.project_id ?? null,
  clientId: r.client_id ?? null,
  linkSource: r.link_source ?? null,
  mailboxIds: r.mailbox_ids ?? [],
  labels: r.my_labels ?? [],
  mine: false, // set by the repository from the member's mailboxes
  involved: false, // set by the repository (my_email_threads / am_on_thread)
  assignedTo: r.assigned_to ?? null,
  assignedBy: r.assigned_by ?? null,
  assignedAt: r.assigned_at ?? null,
  tagIds: r.tag_ids ?? [],
});

const toTag = (r: Row): EmailTag => ({
  id: r.id,
  name: r.name,
  color: r.color,
  createdBy: r.created_by ?? null,
});

/** Marks a conversation as yours when it's in one of your mailboxes. */
const withMine = (t: ThreadSummary, mine: ReadonlySet<string>): ThreadSummary => ({
  ...t,
  mine: t.mailboxIds.some(id => mine.has(id)),
});

const toMessage = (r: Row): EmailMessage => ({
  id: r.id,
  threadId: r.thread_id,
  from: { name: r.from_name || '', email: r.from_address },
  to: r.to_addresses ?? [],
  cc: r.cc_addresses ?? [],
  bcc: r.bcc_addresses ?? [],
  subject: r.subject || '',
  sentAt: r.sent_at,
  html: sanitizeReceivedHtml(r.body_html || ''),
  text: r.body_text || htmlToText(r.body_html || ''),
  direction: r.direction,
  sentById: r.sent_by ?? null,
  attachments: ((r.email_attachments ?? []) as Row[]).map(a => ({
    id: a.id,
    filename: a.filename || 'attachment',
    mimeType: a.mime_type,
    sizeBytes: Number(a.size_bytes) || 0,
    inline: a.is_inline === true,
    contentId: a.content_id ?? null,
  })),
});

/** How many conversations the inbox loads at once. */
const INBOX_LIMIT = 300;
/** A project's conversations: "hundreds" is normal, this is a safety cap. */
const PROJECT_EMAILS_LIMIT = 2000;

/** Live sending goes through the Gmail API in routes/inbox.ts, not through this repository. */
const SENDING_OFF = 'Sending needs the Gmail connection on the API server.';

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
    const members = (check(profiles) || []).map(toMember);
    // Inactive = suspended in Google, in no CRM group, or not a company account.
    if (!members.some(m => m.id === this.actorId)) {
      throw new HttpError(403, 'Your account does not have access to the CRM. Ask an Admin.');
    }
    return {
      members,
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
          task_type: input.taskType ?? null,
          task_subtype: input.taskType === 'link_building' ? (input.taskSubtype ?? null) : null,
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

  private async actorMember(): Promise<Member> {
    const row = check(
      await this.db.from('profiles').select('*').eq('id', this.actorId).single(),
    ) as Row;
    return toMember(row);
  }

  /** The row after an update; an empty result means the row policies refused it. */
  async taskForFiles(taskId: string) {
    const row = check(
      await this.db
        .from('tasks')
        .select('*, projects(name, clients(brand_name, legal_name))')
        .eq('id', taskId)
        .maybeSingle(),
    ) as Row | null;
    if (!row) throw new HttpError(404, 'Task not found');
    const project = row.projects as Row | null;
    const client = project?.clients as Row | null;
    return {
      task: toTask(row),
      projectName: project?.name || 'Project',
      clientName: client?.brand_name || client?.legal_name || 'Client',
    };
  }

  async listTaskFiles(taskId: string): Promise<TaskFile[]> {
    const rows = check(
      await this.db.from('task_files').select('*').eq('task_id', taskId).order('created_at'),
    ) as Row[];
    return rows.map(toTaskFile);
  }

  async addTaskFile(taskId: string, file: NewTaskFile): Promise<TaskFile> {
    const row = check(
      await this.db
        .from('task_files')
        .insert({
          task_id: taskId,
          kind: file.kind,
          name: file.name,
          url: file.url,
          drive_file_id: file.driveFileId ?? null,
          mime_type: file.mimeType ?? null,
          size_bytes: file.sizeBytes ?? null,
          added_by: this.actorId,
        })
        .select()
        .single(),
    );
    return toTaskFile(row);
  }

  async removeTaskFile(fileId: string): Promise<TaskFile> {
    const rows = check(
      await this.db.from('task_files').delete().eq('id', fileId).select(),
    ) as Row[];
    if (!rows.length) {
      const exists = check(
        await this.db.from('task_files').select('id').eq('id', fileId).maybeSingle(),
      );
      throw exists
        ? new HttpError(403, "Only whoever added it, the project's PM or a manager can remove it")
        : new HttpError(404, 'File not found');
    }
    return toTaskFile(rows[0]);
  }

  private updated(rows: Row[] | null, what: string): Row {
    if (!rows?.length) throw new HttpError(403, `You can't edit this ${what}`);
    return rows[0];
  }

  async updateProject(projectId: string, changes: ProjectUpdate): Promise<Project> {
    const [actor, found] = await Promise.all([
      this.actorMember(),
      this.db.from('projects').select('*').eq('id', projectId).maybeSingle(),
    ]);
    const row = check(found) as Row | null;
    if (!row) throw new HttpError(404, 'Project not found');
    const project = toProject(row);
    validateProjectUpdate(project, changes);
    const { pmId, ...rest } = changes;
    if (pmId !== undefined && pmId !== project.pmId) {
      if (!canReassignProjectPM(actor.role)) {
        throw new HttpError(403, "Only Admins and Senior PMs can change a project's PM");
      }
      // Locks the project, notifies the new PM and is audited.
      check(await this.db.rpc('reassign_project_pm', { p_project_id: projectId, p_pm_id: pmId }));
    }
    const update: Row = {};
    if (rest.name !== undefined) update.name = rest.name.trim();
    if (rest.category !== undefined) update.category = rest.category;
    if (rest.description !== undefined) update.description = rest.description;
    if (rest.budgetUsd !== undefined) update.budget_usd = rest.budgetUsd;
    if (rest.status !== undefined) update.status = rest.status;
    if (rest.plannedStart !== undefined) update.planned_start = rest.plannedStart;
    if (rest.dueDate !== undefined) update.due_date = rest.dueDate;
    if (!Object.keys(update).length) {
      return toProject(
        check(await this.db.from('projects').select('*').eq('id', projectId).single()) as Row,
      );
    }
    const rows = check(
      await this.db.from('projects').update(update).eq('id', projectId).select(),
    ) as Row[];
    return toProject(this.updated(rows, 'project'));
  }

  async updateTask(taskId: string, changes: TaskUpdate): Promise<Task> {
    const row = check(
      await this.db.from('tasks').select('*').eq('id', taskId).maybeSingle(),
    ) as Row | null;
    if (!row) throw new HttpError(404, 'Task not found');
    const task = toTask(row);
    validateTaskUpdate(task, changes);
    const update: Row = {};
    if (changes.title !== undefined) update.title = changes.title.trim();
    if (changes.description !== undefined) update.description = changes.description;
    if (changes.requestedBy !== undefined) update.requested_by = changes.requestedBy;
    if (changes.purpose !== undefined) update.purpose = changes.purpose;
    if (changes.priority !== undefined) update.priority = changes.priority;
    if (changes.plannedStart !== undefined) update.planned_start = changes.plannedStart;
    if (changes.dueDate !== undefined) update.due_date = changes.dueDate;
    if (changes.assigneeId !== undefined) update.assignee_id = changes.assigneeId;
    if (changes.taskType !== undefined) update.task_type = changes.taskType;
    if (changes.taskSubtype !== undefined) update.task_subtype = changes.taskSubtype;
    // Only link building has a link type.
    const type = changes.taskType !== undefined ? changes.taskType : task.taskType;
    if (type !== 'link_building' && (task.taskSubtype || changes.taskSubtype))
      update.task_subtype = null;
    const rows = check(
      await this.db.from('tasks').update(update).eq('id', taskId).select(),
    ) as Row[];
    return toTask(this.updated(rows, 'task'));
  }

  async updateClient(clientId: string, changes: ClientUpdate): Promise<Client> {
    const row = check(
      await this.db.from('clients').select('*').eq('id', clientId).maybeSingle(),
    ) as Row | null;
    if (!row) throw new HttpError(404, 'Client not found');
    validateClientUpdate(changes);
    const update: Row = {};
    if (changes.legalName !== undefined) update.legal_name = changes.legalName.trim();
    if (changes.brandName !== undefined) update.brand_name = changes.brandName;
    if (changes.summary !== undefined) update.summary = changes.summary;
    const rows = check(
      await this.db.from('clients').update(update).eq('id', clientId).select(),
    ) as Row[];
    return toClient(this.updated(rows, 'client'));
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

  async updateMember(memberId: string, changes: MemberUpdate): Promise<Member> {
    // Same rules as demo mode for clear messages; RLS + the guard trigger enforce them again.
    const people = (check(
      await this.db.from('profiles').select('*').in('id', [this.actorId, memberId]),
    ) ?? []) as Row[];
    const actorRow = people.find(r => r.id === this.actorId);
    const targetRow = people.find(r => r.id === memberId);
    if (!actorRow) throw new Error('Your profile was not found');
    if (!targetRow) throw new Error('Staff member not found');
    validateMemberUpdate(toMember(actorRow), toMember(targetRow), changes);

    const update: Row = {};
    if (changes.role !== undefined) update.role = changes.role;
    if (changes.department !== undefined) update.department = changes.department;
    const rows = check(
      await this.db.from('profiles').update(update).eq('id', memberId).select(),
    ) as Row[];
    if (!rows?.length) throw new Error('Staff member not found');
    return toMember(rows[0]);
  }

  async listPeople(): Promise<PeopleResponse> {
    await this.requireAdmin();
    const [profiles, directory, exclusions, linkRows] = await Promise.all([
      this.db.from('profiles').select('*').order('display_name'),
      this.db.from('staff_directory').select('*'),
      this.db.from('mail_import_exclusions').select('email'),
      this.db.from('account_links').select('linked_email, main_email'),
    ]);
    // (Before 0015_mail_import_exclusions.sql there's no list: everyone's mail may be imported.)
    const excluded = new Set(((exclusions.data ?? []) as Row[]).map(r => r.email as string));
    // (Before 0019_linked_accounts.sql there are no links.)
    const links = ((linkRows.data ?? []) as Row[]).map(r => ({
      linkedEmail: r.linked_email as string,
      mainEmail: r.main_email as string,
    }));
    const linkedTo = (email: string | null) =>
      links.filter(l => l.mainEmail === email).map(l => l.linkedEmail);
    const dirRows = (check(directory) ?? []) as Row[];
    const dirByEmail = new Map(dirRows.map(d => [d.email as string, d]));

    const all: StaffRecord[] = ((check(profiles) ?? []) as Row[]).map(r => ({
      id: r.id,
      name: r.display_name || r.email || 'Unknown',
      email: r.email ?? null,
      role: r.role,
      department: r.department ?? null,
      jobTitle: r.job_title ?? null,
      avatarUrl: r.avatar_url ?? null,
      status: r.is_active ? 'active' : 'deactivated',
      managedByGoogle: r.managed_by_google === true,
      mailImport: !excluded.has(r.email),
      linkedAccounts: linkedTo(r.email ?? null),
    }));
    // In Google's directory but never signed in to the CRM.
    const known = new Set(all.map(p => p.email));
    for (const d of dirRows) {
      if (known.has(d.email)) continue;
      all.push({
        id: `directory:${d.email}`,
        name: d.full_name || d.email,
        email: d.email,
        role: d.crm_role ?? null,
        department: d.department ?? null,
        jobTitle: d.job_title ?? null,
        avatarUrl: null,
        status: d.suspended || !d.crm_role ? 'deactivated' : 'not_signed_in',
        managedByGoogle: true,
        mailImport: !excluded.has(d.email),
        linkedAccounts: linkedTo(d.email),
      });
    }
    const linked = new Set(links.map(l => l.linkedEmail));
    const linkSuggestions = suggestAccountLinks(
      all
        .filter(p => p.email && dirByEmail.has(p.email))
        .map(p => {
          const d = dirByEmail.get(p.email!)!;
          return {
            email: p.email!,
            name: p.name,
            employeeId: (d.employee_id as string | null) ?? null,
            role: (d.crm_role as Role | null) ?? null,
            status: p.status,
            suspended: d.suspended === true,
          };
        }),
      links,
    );
    const synced = dirRows
      .map(d => d.synced_at as string)
      .sort()
      .pop();
    return {
      // A linked account is part of its main account's row, not a person of its own.
      people: all.filter(p => !p.email || !linked.has(p.email)),
      lastDirectorySync: synced ?? null,
      linkSuggestions,
    };
  }

  async linkAccounts(mainEmail: string, linkedEmail: string): Promise<void> {
    await this.requireAdmin();
    check(await this.db.rpc('link_accounts', { p_main: mainEmail, p_linked: linkedEmail }));
  }

  async unlinkAccount(linkedEmail: string): Promise<void> {
    await this.requireAdmin();
    check(await this.db.rpc('unlink_account', { p_linked: linkedEmail }));
  }

  async setMailImport(email: string, on: boolean): Promise<void> {
    await this.requireAdmin();
    check(await this.db.rpc('set_mail_import', { p_email: email, p_on: on }));
  }

  async mailboxAccess(mailboxId: string): Promise<MailboxAccessResponse> {
    await this.requireAdmin();
    const box = check(
      await this.db
        .from('mailboxes')
        .select('id, address, display_name, kind')
        .eq('id', mailboxId)
        .maybeSingle(),
    ) as Row | null;
    if (!box) throw new HttpError(404, 'Mailbox not found');
    if (box.kind !== 'shared') {
      throw new HttpError(400, "Personal mailboxes are their owner's only");
    }
    const grants = (check(
      await this.db
        .from('mailbox_permissions')
        .select('member_id, can_read, can_send')
        .eq('mailbox_id', mailboxId),
    ) ?? []) as Row[];
    const ids = grants.filter(g => g.can_read || g.can_send).map(g => g.member_id as string);
    const people = ids.length
      ? ((check(await this.db.from('profiles').select('id, display_name, email').in('id', ids)) ??
          []) as Row[])
      : [];
    const byId = new Map(people.map(p => [p.id as string, p]));
    return {
      mailboxId: box.id,
      address: box.address,
      displayName: box.display_name || box.address,
      people: grants
        .filter(g => g.can_read || g.can_send)
        .map(g => {
          const p = byId.get(g.member_id);
          return {
            memberId: g.member_id as string,
            name: (p?.display_name || p?.email || 'Unknown') as string,
            email: (p?.email ?? null) as string | null,
            access: (g.can_send ? 'send' : 'read') as MailboxAccessLevel,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  async setMailboxAccess(
    mailboxId: string,
    memberId: string,
    access: MailboxAccessLevel | 'none',
  ): Promise<MailboxAccessResponse> {
    await this.requireAdmin();
    check(
      await this.db.rpc('set_mailbox_access', {
        p_mailbox: mailboxId,
        p_member: memberId,
        p_access: access,
      }),
    );
    return this.mailboxAccess(mailboxId);
  }

  async removeSharedMailbox(mailboxId: string): Promise<void> {
    await this.requireAdmin();
    check(await this.db.rpc('remove_shared_mailbox', { p_mailbox: mailboxId }));
  }

  async listAudit(): Promise<AuditEntry[]> {
    await this.requireAdmin();
    const rows = check(
      await this.db
        .from('audit_log')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500),
    ) as Row[];
    return (rows ?? []).map(r => ({
      id: r.id,
      at: r.created_at,
      action: r.action,
      actorId: r.actor_id ?? null,
      actorName: r.actor_name,
      target: r.target,
      detail: r.detail ?? '',
    }));
  }

  /** Clear 403 for non-Admins; the database's row policies return nothing to them anyway. */
  async requireAdmin() {
    if (!canManageStaff(await this.actorRole())) {
      throw new HttpError(403, 'Only Admins can do this');
    }
  }

  // ─── Shared inbox (rows come from the Gmail sync; RLS decides what each person sees) ──

  async loadInbox(): Promise<InboxResponse> {
    try {
      const list = () => this.db.from('email_thread_list').select('*');
      const [mailboxes, latest, assigned, tags, onIt] = await Promise.all([
        this.db.rpc('my_mailboxes'),
        list().order('last_message_at', { ascending: false }).limit(INBOX_LIMIT),
        // Everything assigned to you, however old.
        list()
          .eq('assigned_to', this.actorId)
          .order('last_message_at', { ascending: false })
          .limit(INBOX_LIMIT),
        this.loadTags(),
        // The newest conversations you're on (sender, To, Cc or Bcc), in anyone's mailbox.
        this.db.rpc('my_email_threads', { p_limit: INBOX_LIMIT }),
      ]);
      const boxes = ((check(mailboxes) ?? []) as Row[]).map(toMailbox);
      const mine = new Set(boxes.filter(b => b.canRead).map(b => b.id));
      const rows = new Map<string, Row>();
      // (Before 0012_email_triage.sql there's no assignment column: skip that part.)
      const mineToDo = assigned.error ? [] : (assigned.data ?? []);
      for (const r of [...(check(latest) ?? []), ...mineToDo] as Row[]) {
        rows.set(r.id, r);
      }
      // (Before 0020_emails_youre_on.sql there's no such function: nothing is marked.)
      const involved = new Set(
        onIt.error ? [] : ((onIt.data ?? []) as unknown[]).map(v => String(v)),
      );
      const missing = [...involved].filter(id => !rows.has(id));
      for (let i = 0; i < missing.length; i += 100) {
        const more = check(await list().in('id', missing.slice(i, i + 100))) as Row[] | null;
        for (const r of more ?? []) rows.set(r.id, r);
      }
      return {
        mailboxes: boxes,
        threads: [...rows.values()]
          .map(r => ({ ...withMine(toThread(r), mine), involved: involved.has(r.id) }))
          .sort((x, y) => y.lastMessageAt.localeCompare(x.lastMessageAt)),
        sendingEnabled: false,
        tags,
      };
    } catch (e) {
      // Before 0006_email.sql has been run, the table and function don't exist yet.
      if (e instanceof Error && /my_mailboxes|email_thread_list|schema cache/.test(e.message)) {
        throw new HttpError(
          503,
          'The inbox database is not set up yet (migration 0006_email.sql).',
        );
      }
      throw e;
    }
  }

  async loadThread(threadId: string): Promise<ThreadResponse> {
    const [thread, messages] = await Promise.all([
      this.db.from('email_thread_list').select('*').eq('id', threadId).maybeSingle(),
      this.db
        .from('email_messages')
        .select('*, email_attachments(*)')
        .eq('thread_id', threadId)
        .order('sent_at', { ascending: true }),
    ]);
    const row = check(thread) as Row | null;
    if (!row) throw new HttpError(404, 'Conversation not found');
    const [boxes, onIt] = await Promise.all([
      this.myMailboxes(),
      this.db.rpc('am_on_thread', { p_thread: threadId }),
    ]);
    const mine = new Set(boxes.filter(b => b.canRead).map(b => b.id));
    return {
      thread: { ...withMine(toThread(row), mine), involved: onIt.data === true },
      messages: ((check(messages) ?? []) as Row[]).map(toMessage),
    };
  }

  /** Linked conversations are readable by all staff, so this is the whole project's mail. */
  async projectEmails(projectId: string): Promise<InboxResponse> {
    const [mailboxes, threads, tags] = await Promise.all([
      this.myMailboxes(),
      this.db
        .from('email_thread_list')
        .select('*')
        .eq('project_id', projectId)
        .order('last_message_at', { ascending: false })
        .limit(PROJECT_EMAILS_LIMIT),
      this.loadTags(),
    ]);
    const mine = new Set(mailboxes.filter(b => b.canRead).map(b => b.id));
    return {
      mailboxes,
      threads: ((check(threads) ?? []) as Row[]).map(r => withMine(toThread(r), mine)),
      sendingEnabled: false,
      tags,
    };
  }

  async assignThread(threadId: string, memberId: string | null): Promise<ThreadResponse> {
    check(await this.db.rpc('assign_email_thread', { p_thread: threadId, p_member: memberId }));
    return this.loadThread(threadId);
  }

  async tagThread(threadId: string, tagId: string, on: boolean): Promise<ThreadResponse> {
    check(
      await this.db.rpc('set_email_thread_tag', { p_thread: threadId, p_tag: tagId, p_on: on }),
    );
    return this.loadThread(threadId);
  }

  async createTag(name: string, color: TagColor): Promise<EmailTag> {
    const id = check(await this.db.rpc('create_email_tag', { p_name: name, p_color: color }));
    const row = check(await this.db.from('email_tags').select('*').eq('id', id).single());
    return toTag(row as Row);
  }

  async deleteTag(tagId: string): Promise<void> {
    check(await this.db.rpc('delete_email_tag', { p_tag: tagId }));
  }

  /** Before 0012_email_triage.sql has been run there are no tags yet: show none. */
  private async loadTags(): Promise<EmailTag[]> {
    const { data, error } = await this.db.from('email_tags').select('*').order('name');
    if (error) return [];
    return ((data ?? []) as Row[]).map(toTag);
  }

  async myMailboxes(): Promise<Mailbox[]> {
    return ((check(await this.db.rpc('my_mailboxes')) ?? []) as Row[]).map(toMailbox);
  }

  /** Row Level Security only returns it if the member may read the message. */
  async attachmentSource(attachmentId: string) {
    const row = check(
      await this.db
        .from('email_attachments')
        .select('filename, mime_type, gmail_message_id, gmail_part_id, mailboxes(address)')
        .eq('id', attachmentId)
        .maybeSingle(),
    ) as Row | null;
    if (!row) return null;
    const box = Array.isArray(row.mailboxes) ? row.mailboxes[0] : row.mailboxes;
    return {
      filename: row.filename || 'attachment',
      mimeType: row.mime_type || 'application/octet-stream',
      mailboxAddress: box?.address ?? null,
      gmailMessageId: row.gmail_message_id ?? null,
      partId: row.gmail_part_id ?? null,
    };
  }

  async markThreadRead(threadId: string): Promise<void> {
    check(await this.db.rpc('mark_email_thread_read', { p_thread: threadId }));
  }

  async linkThread(threadId: string, projectId: string | null): Promise<ThreadResponse> {
    check(await this.db.rpc('link_email_thread', { p_thread: threadId, p_project: projectId }));
    return this.loadThread(threadId);
  }

  async replyToThread(_threadId: string, _input: ReplyInput): Promise<ThreadResponse> {
    throw new HttpError(503, SENDING_OFF);
  }

  async composeEmail(_input: ComposeInput): Promise<ThreadResponse> {
    throw new HttpError(503, SENDING_OFF);
  }

  async threadAction(_threadId: string, _action: ThreadAction): Promise<ThreadResponse> {
    throw new HttpError(503, SENDING_OFF);
  }

  /**
   * Uploads to avatars/<user id>/<timestamp>.<ext> (storage policies only allow the user's own
   * folder), saves the public URL via set_my_avatar, then deletes the user's older photos.
   * A new file name each time means browsers and CDNs never show a stale cached photo.
   */
  async setAvatar(image: Buffer, contentType: AvatarContentType): Promise<string> {
    const path = `${this.actorId}/${Date.now()}.${AVATAR_EXTENSION[contentType]}`;
    const storage = this.db.storage.from(AVATAR_BUCKET);
    check(await storage.upload(path, image, { contentType, upsert: false }));
    const avatarUrl = storage.getPublicUrl(path).data.publicUrl;
    try {
      check(await this.db.rpc('set_my_avatar', { p_url: avatarUrl }));
    } catch (e) {
      await storage.remove([path]); // don't leave an orphaned upload behind
      throw e;
    }
    await this.deleteOwnPhotos(path);
    return avatarUrl;
  }

  async setEmailAlerts(on: boolean): Promise<void> {
    check(await this.db.rpc('set_my_email_alerts', { p_on: on }));
  }

  async removeAvatar(): Promise<void> {
    check(await this.db.rpc('set_my_avatar', { p_url: null }));
    await this.deleteOwnPhotos();
  }

  /** Best-effort cleanup of the user's stored photos, optionally keeping one path. */
  private async deleteOwnPhotos(keepPath?: string) {
    const storage = this.db.storage.from(AVATAR_BUCKET);
    const { data } = await storage.list(this.actorId, { limit: 100 });
    const old = (data ?? [])
      .map(file => `${this.actorId}/${file.name}`)
      .filter(path => path !== keepPath);
    if (old.length) await storage.remove(old);
  }
}
