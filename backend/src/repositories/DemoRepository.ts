/**
 * In-memory repository for DEMO_MODE.
 * Uses the same business rules as production (@dabaran/shared) on illustrative seed data.
 * Data lives only while the server runs; POST /api/demo/reset restores the seed.
 */
import {
  addTaskActivity,
  assignPendingPM,
  createClient,
  createProject,
  createTask,
  markNotificationsRead,
  updateClient,
  updateMember,
  updateProject,
  updateTask,
  type ClientUpdate,
  type ProjectUpdate,
  type TaskUpdate,
  AUDIT_ACTION_LABEL,
  canManageStaff,
  canReadThread,
  isOnMessages,
  emailDomain,
  htmlToText,
  suggestAccountLinks,
  replyRecipients,
  replySubject,
  addAddresses,
  ACTION_LABELS,
  base64Bytes,
  validateOutgoingAttachments,
  ROLE_LABEL,
  validateOutgoingEmail,
  type AssignPMResponse,
  type AuditAction,
  type AuditEntry,
  type AvatarContentType,
  type ClientInput,
  type ComposeInput,
  type CRMState,
  type EmailAddress,
  type EmailMessage,
  type InboxResponse,
  type Mailbox,
  type MailboxAccessLevel,
  type MailboxAccessResponse,
  type MailboxSyncStatus,
  type OutgoingAttachment,
  type PeopleResponse,
  type Member,
  type MemberUpdate,
  type ProjectInput,
  type ReplyInput,
  type StaffRecord,
  type TaskInput,
  type TaskStatus,
  type ThreadAction,
  type EmailTag,
  type TagColor,
  type ThreadResponse,
  type ThreadSummary,
  type TaskFile,
} from '@dabaran/shared';
import { seedAudit, seedCRM } from '../data/seed';
import { seedMail, type DemoMail, type DemoThread } from '../data/seedMail';
import { sanitizeComposedHtml, sanitizeReceivedHtml } from '../mail/sanitize';
import { HttpError } from '../http/errors';
import type { CRMRepository, NewTaskFile } from './CRMRepository';

/** Default persona when a demo request does not say who it is. */
export const DEFAULT_DEMO_USER = 'senior-1';

/** The single shared in-memory data set for one running server. */
export interface DemoStore {
  state: CRMState;
  /** Newest first, like the database's audit_log. */
  audit: AuditEntry[];
  /** Sample mailboxes and conversations for the shared inbox. */
  mail: DemoMail;
  /** Emails whose Gmail an Admin keeps out of the CRM. */
  mailExclusions: Set<string>;
  /** Linked account email → its main account's email. */
  accountLinks: Map<string, string>;
  /** Files and links on tasks (no real Drive in demo mode). */
  files: TaskFile[];
  reset(): void;
}

/** Employee IDs from the (pretend) Google directory: Nadia has an account on both Workspaces. */
const DEMO_EMPLOYEE_IDS: Record<string, string> = {
  'alex@dabaran.example': 'DAB-001',
  'nadia@dabaran.example': 'DAB-002',
  'nadia@kinetic-flow.example': 'DAB-002',
};

/** Directory accounts that never signed in to the demo. */
const DEMO_OTHER_ACCOUNTS: StaffRecord[] = [
  {
    id: 'directory:nadia@kinetic-flow.example',
    name: 'Nadia Khan',
    email: 'nadia@kinetic-flow.example',
    role: null,
    department: 'Management',
    jobTitle: 'Senior Project Manager',
    avatarUrl: null,
    status: 'deactivated',
    managedByGoogle: true,
    mailImport: true,
    linkedAccounts: [],
  },
];

export function createDemoStore(): DemoStore {
  const store: DemoStore = {
    state: seedCRM(),
    audit: seedAudit(),
    mail: seedMail(),
    mailExclusions: new Set<string>(),
    accountLinks: new Map<string, string>(),
    files: [],
    reset() {
      store.state = seedCRM();
      store.audit = seedAudit();
      store.mail = seedMail();
      store.mailExclusions = new Set<string>();
      store.accountLinks = new Map<string, string>();
      store.files = [];
    },
  };
  return store;
}

export class DemoRepository implements CRMRepository {
  constructor(
    private readonly store: DemoStore,
    readonly actorId: string,
  ) {}

  async loadWorkspace(): Promise<CRMState> {
    const { state } = this.store;
    // Mirror the database policy: members only receive their own notifications.
    return { ...state, notices: state.notices.filter(n => n.recipientId === this.actorId) };
  }

  async createProject(input: ProjectInput) {
    const result = createProject(this.store.state, this.actorId, input);
    this.store.state = result.state;
    const pm = this.name(result.project.pmId);
    this.audit(
      'project_created',
      this.projectLabel(result.project.id),
      pm ? `PM: ${pm}` : 'No PM yet',
    );
    return result.project;
  }

  async assignProjectManager(projectId: string, pmId: string): Promise<AssignPMResponse> {
    const result = assignPendingPM(this.store.state, this.actorId, projectId, pmId);
    this.store.state = result.state;
    if (result.status === 'assigned') {
      this.audit('pm_assigned', this.projectLabel(projectId), this.name(pmId) ?? '');
    }
    return {
      status: result.status,
      assignedByName: result.assignedBy?.name ?? null,
      assignedToName: result.assignedTo?.name ?? null,
    };
  }

  async createTask(input: TaskInput) {
    const result = createTask(this.store.state, this.actorId, input);
    this.store.state = result.state;
    return result.task;
  }

  async taskForFiles(taskId: string) {
    const { state } = this.store;
    const task = state.tasks.find(t => t.id === taskId);
    if (!task) throw new HttpError(404, 'Task not found');
    const project = state.projects.find(p => p.id === task.projectId);
    const client = state.clients.find(c => c.id === project?.clientId);
    return {
      task,
      projectName: project?.name || 'Project',
      clientName: client?.brandName || client?.legalName || 'Client',
    };
  }

  async listTaskFiles(taskId: string) {
    await this.taskForFiles(taskId);
    return this.store.files.filter(f => f.taskId === taskId);
  }

  /** Same rules and history lines as 0025_task_files.sql. */
  async addTaskFile(taskId: string, file: NewTaskFile) {
    await this.taskForFiles(taskId);
    if (!file.name.trim()) throw new HttpError(400, 'Give the file a name');
    if (!/^https:\/\//i.test(file.url)) throw new HttpError(400, 'Links must start with https://');
    const added: TaskFile = {
      id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      taskId,
      kind: file.kind,
      name: file.name,
      url: file.url,
      driveFileId: file.driveFileId ?? null,
      mimeType: file.mimeType ?? null,
      sizeBytes: file.sizeBytes ?? null,
      addedBy: this.actorId,
      createdAt: new Date().toISOString(),
    };
    this.store.files.push(added);
    this.logFile(
      taskId,
      `${file.kind === 'link' ? 'Added a link: ' : 'Added a file: '}${file.name}`,
    );
    return added;
  }

  async removeTaskFile(fileId: string) {
    const { state } = this.store;
    const file = this.store.files.find(f => f.id === fileId);
    if (!file) throw new HttpError(404, 'File not found');
    const actor = state.members.find(m => m.id === this.actorId);
    const task = state.tasks.find(t => t.id === file.taskId);
    const pmId = state.projects.find(p => p.id === task?.projectId)?.pmId;
    const allowed =
      file.addedBy === this.actorId ||
      actor?.role === 'admin' ||
      actor?.role === 'senior_pm' ||
      pmId === this.actorId;
    if (!allowed)
      throw new HttpError(
        403,
        "Only whoever added it, the project's PM or a manager can remove it",
      );
    this.store.files = this.store.files.filter(f => f.id !== fileId);
    this.logFile(file.taskId, `Removed ${file.name}`);
    return file;
  }

  private logFile(taskId: string, message: string) {
    this.store.state.activities.unshift({
      id: `activity-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      taskId,
      actorId: this.actorId,
      type: 'edited',
      message,
      createdAt: new Date().toISOString(),
    });
  }

  async addTaskActivity(taskId: string, message: string, status?: TaskStatus) {
    this.store.state = addTaskActivity(this.store.state, this.actorId, taskId, message, status);
  }

  async updateProject(projectId: string, changes: ProjectUpdate) {
    const before = this.store.state.projects.find(p => p.id === projectId);
    this.store.state = this.mapErrors(() =>
      updateProject(this.store.state, this.actorId, projectId, changes),
    );
    const project = this.store.state.projects.find(p => p.id === projectId)!;
    if (before && before.pmId !== project.pmId) {
      this.audit(
        before.pmId ? 'pm_reassigned' : 'pm_assigned',
        this.projectLabel(projectId),
        before.pmId
          ? `${this.name(before.pmId)} → ${this.name(project.pmId)}`
          : (this.name(project.pmId) ?? ''),
      );
    }
    return project;
  }

  async updateTask(taskId: string, changes: TaskUpdate) {
    this.store.state = this.mapErrors(() =>
      updateTask(this.store.state, this.actorId, taskId, changes),
    );
    return this.store.state.tasks.find(t => t.id === taskId)!;
  }

  async updateClient(clientId: string, changes: ClientUpdate) {
    this.store.state = this.mapErrors(() =>
      updateClient(this.store.state, this.actorId, clientId, changes),
    );
    return this.store.state.clients.find(c => c.id === clientId)!;
  }

  /** Same statuses as live mode: missing → 404, not allowed → 403, bad input → 400. */
  private mapErrors<T>(work: () => T): T {
    try {
      return work();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (/not found/i.test(message)) throw new HttpError(404, message);
      if (/^Only /i.test(message)) throw new HttpError(403, message);
      throw e;
    }
  }

  async createClient(input: ClientInput) {
    const result = createClient(this.store.state, this.actorId, input);
    this.store.state = result.state;
    return result.client;
  }

  async markAllNotificationsRead() {
    this.store.state = markNotificationsRead(this.store.state, this.actorId);
  }

  async updateMember(memberId: string, changes: MemberUpdate) {
    const before = this.store.state.members.find(m => m.id === memberId);
    const result = updateMember(this.store.state, this.actorId, memberId, changes);
    this.store.state = result.state;
    const after = result.member;
    if (before && before.role !== after.role) {
      this.audit(
        'role_changed',
        after.name,
        `${ROLE_LABEL[before.role]} → ${ROLE_LABEL[after.role]}`,
      );
    }
    if (before && before.department !== after.department) {
      this.audit(
        'department_changed',
        after.name,
        `${before.department ?? 'Not set'} → ${after.department ?? 'Not set'}`,
      );
    }
    return result.member;
  }

  async listPeople(): Promise<PeopleResponse> {
    await this.requireAdmin();
    const links = [...this.store.accountLinks].map(([linkedEmail, mainEmail]) => ({
      linkedEmail,
      mainEmail,
    }));
    const all: StaffRecord[] = [
      ...this.store.state.members.map((m): StaffRecord => ({
        id: m.id,
        name: m.name,
        email: m.email ?? null,
        role: m.role,
        department: m.department ?? null,
        jobTitle: m.jobTitle ?? null,
        avatarUrl: m.avatarUrl ?? null,
        status: 'active',
        managedByGoogle: m.managedByGoogle === true,
        mailImport: !this.store.mailExclusions.has((m.email ?? '').toLowerCase()),
        linkedAccounts: [],
      })),
      ...DEMO_OTHER_ACCOUNTS.map(p => ({ ...p })),
    ].map(p => ({
      ...p,
      linkedAccounts: links.filter(l => l.mainEmail === p.email).map(l => l.linkedEmail),
    }));
    const linkSuggestions = suggestAccountLinks(
      all
        .filter(p => p.email)
        .map(p => ({
          email: p.email!,
          name: p.name,
          employeeId: DEMO_EMPLOYEE_IDS[p.email!] ?? null,
          role: p.role,
          status: p.status,
          suspended: false,
        })),
      links,
    );
    return {
      people: all.filter(p => !p.email || !this.store.accountLinks.has(p.email)),
      lastDirectorySync: null,
      linkSuggestions,
    };
  }

  /** Same checks as public.link_accounts (0019); demo mode imports no mail. */
  async linkAccounts(mainEmail: string, linkedEmail: string) {
    await this.requireAdmin();
    const main = mainEmail.trim().toLowerCase();
    const linked = linkedEmail.trim().toLowerCase();
    const id = DEMO_EMPLOYEE_IDS[main];
    if (main === linked) throw new HttpError(400, 'Choose two different accounts');
    if (!id || id !== DEMO_EMPLOYEE_IDS[linked]) {
      throw new HttpError(
        400,
        `${main} and ${linked} don't have the same Employee ID in Google Admin`,
      );
    }
    const links = this.store.accountLinks;
    if (links.has(main))
      throw new HttpError(400, `${main} is already linked to another main account`);
    if ([...links.values()].includes(linked)) {
      throw new HttpError(
        400,
        `${linked} is the main account for other accounts. Unlink those first.`,
      );
    }
    const current = links.get(linked);
    if (current === main) return;
    if (current) throw new HttpError(400, `${linked} is already linked to another main account`);
    links.set(linked, main);
    const name = this.store.state.members.find(m => m.email?.toLowerCase() === main)?.name ?? main;
    this.audit('accounts_linked', name, `${linked} linked to ${main} (same Employee ID)`);
  }

  async unlinkAccount(linkedEmail: string) {
    await this.requireAdmin();
    const linked = linkedEmail.trim().toLowerCase();
    const main = this.store.accountLinks.get(linked);
    if (!main) return;
    this.store.accountLinks.delete(linked);
    const name = this.store.state.members.find(m => m.email?.toLowerCase() === main)?.name ?? main;
    this.audit('accounts_unlinked', name, `${linked} no longer linked to ${main}`);
  }

  /** Same rules as set_mailbox_access / remove_shared_mailbox (0021). */
  async mailboxAccess(mailboxId: string): Promise<MailboxAccessResponse> {
    await this.requireAdmin();
    const box = this.sharedMailbox(mailboxId);
    const people = this.store.state.members
      .filter(m => box.readers.includes(m.id) || box.senders.includes(m.id))
      .map(m => ({
        memberId: m.id,
        name: m.name,
        email: m.email ?? null,
        access: (box.senders.includes(m.id) ? 'send' : 'read') as MailboxAccessLevel,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { mailboxId: box.id, address: box.address, displayName: box.displayName, people };
  }

  async setMailboxAccess(
    mailboxId: string,
    memberId: string,
    access: MailboxAccessLevel | 'none',
  ): Promise<MailboxAccessResponse> {
    await this.requireAdmin();
    if (!['none', 'read', 'send'].includes(access)) {
      throw new HttpError(400, 'Access must be none, read or send');
    }
    const box = this.sharedMailbox(mailboxId);
    const member = this.store.state.members.find(m => m.id === memberId);
    if (!member) throw new HttpError(400, 'Staff member not found');
    const before = box.senders.includes(memberId)
      ? 'send'
      : box.readers.includes(memberId)
        ? 'read'
        : 'none';
    if (before !== access) {
      box.readers = box.readers.filter(id => id !== memberId);
      box.senders = box.senders.filter(id => id !== memberId);
      if (access !== 'none') box.readers.push(memberId);
      if (access === 'send') box.senders.push(memberId);
      const label = { none: 'no access', read: 'can read', send: 'can read and send' };
      this.audit(
        'mailbox_access_changed',
        member.name,
        `${box.address}: ${label[before]} → ${label[access]}`,
      );
    }
    return this.mailboxAccess(mailboxId);
  }

  async removeSharedMailbox(mailboxId: string) {
    await this.requireAdmin();
    const box = this.sharedMailbox(mailboxId);
    const mail = this.store.mail;
    mail.mailboxes = mail.mailboxes.filter(m => m.id !== box.id);
    for (const t of mail.threads) t.mailboxIds = t.mailboxIds.filter(id => id !== box.id);
    // Conversations no other mailbox holds leave the CRM, unless linked to a project.
    const gone = new Set(
      mail.threads.filter(t => !t.mailboxIds.length && !t.projectId).map(t => t.id),
    );
    mail.threads = mail.threads.filter(t => !gone.has(t.id));
    mail.messages = mail.messages.filter(m => !gone.has(m.threadId));
    this.audit(
      'mailbox_removed',
      box.address,
      'Shared mailbox removed from the CRM; its copies removed (Gmail itself untouched)',
    );
  }

  async demoMailboxes(): Promise<MailboxSyncStatus[]> {
    await this.requireAdmin();
    const members = new Set(this.store.state.members.map(m => m.id));
    return this.store.mail.mailboxes.map(m => ({
      id: m.id,
      address: m.address,
      displayName: m.displayName,
      kind: m.kind,
      status: 'up_to_date',
      importedThreads: this.store.mail.threads.filter(t => t.mailboxIds.includes(m.id)).length,
      accessCount:
        m.kind === 'shared'
          ? new Set([...m.readers, ...m.senders].filter(id => members.has(id))).size
          : 0,
      lastSyncedAt: m.lastSyncedAt,
      error: null,
    }));
  }

  private sharedMailbox(mailboxId: string) {
    const box = this.store.mail.mailboxes.find(m => m.id === mailboxId);
    if (!box) throw new HttpError(404, 'Mailbox not found');
    if (box.kind !== 'shared')
      throw new HttpError(400, "Personal mailboxes are their owner's only");
    return box;
  }

  /** Demo mode imports nothing; the choice is remembered and audited. */
  async setMailImport(email: string, on: boolean) {
    await this.requireAdmin();
    const key = email.trim().toLowerCase();
    const person = this.store.state.members.find(m => m.email?.toLowerCase() === key);
    const changed = on
      ? this.store.mailExclusions.delete(key)
      : !this.store.mailExclusions.has(key);
    if (!on) this.store.mailExclusions.add(key);
    if (changed) {
      this.audit(
        on ? 'mail_import_on' : 'mail_import_off',
        person?.name ?? key,
        on
          ? 'Gmail can be imported into the CRM'
          : 'Gmail kept out of the CRM; copies already imported removed',
      );
    }
  }

  async listAudit(): Promise<AuditEntry[]> {
    await this.requireAdmin();
    return this.store.audit;
  }

  async requireAdmin() {
    const actor = this.store.state.members.find(m => m.id === this.actorId);
    if (!actor || !canManageStaff(actor.role)) {
      throw new HttpError(403, 'Only Admins can do this');
    }
  }

  private name(memberId: string | null | undefined) {
    return this.store.state.members.find(m => m.id === memberId)?.name ?? null;
  }

  private projectLabel(projectId: string) {
    const { state } = this.store;
    const project = state.projects.find(p => p.id === projectId);
    const client = state.clients.find(c => c.id === project?.clientId);
    return `${client?.brandName || client?.legalName || 'Unknown client'} · ${project?.name ?? ''}`;
  }

  private audit(action: AuditAction, target: string, detail: string) {
    this.store.audit = [
      {
        id: `audit-${Date.now()}-${this.store.audit.length + 1}`,
        at: new Date().toISOString(),
        action,
        actorId: this.actorId,
        actorName: this.name(this.actorId) ?? AUDIT_ACTION_LABEL[action],
        target,
        detail,
      },
      ...this.store.audit,
    ].slice(0, 500);
  }

  // ─── Shared inbox ─────────────────────────────────────────────────────────

  async loadInbox(): Promise<InboxResponse> {
    const { mailboxes, readable } = this.mailAccess();
    const threads = this.store.mail.threads
      .map(t => this.summarize(t, readable))
      .filter(t => canReadThread(t, readable, this.actorId))
      .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
    return { mailboxes, threads, sendingEnabled: true, tags: this.tags() };
  }

  async projectEmails(projectId: string): Promise<InboxResponse> {
    const { mailboxes, readable } = this.mailAccess();
    const threads = this.store.mail.threads
      .filter(t => t.projectId === projectId)
      .map(t => this.summarize(t, readable))
      .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
    return { mailboxes, threads, sendingEnabled: true, tags: this.tags() };
  }

  async assignThread(threadId: string, memberId: string | null): Promise<ThreadResponse> {
    const thread = this.readableThread(threadId);
    if (memberId === null) {
      Object.assign(thread, { assignedTo: null, assignedBy: null, assignedAt: null });
      return this.threadResponse(thread);
    }
    if (!this.store.state.members.some(m => m.id === memberId)) {
      throw new Error('Staff member not found');
    }
    if (thread.assignedTo === memberId) return this.threadResponse(thread);
    Object.assign(thread, {
      assignedTo: memberId,
      assignedBy: this.actorId,
      assignedAt: new Date().toISOString(),
    });
    if (memberId !== this.actorId) {
      const subject = this.messagesOf(thread.id)[0]?.subject || '(no subject)';
      this.store.state.notices.unshift({
        id: `notice-${Date.now()}-${this.store.state.notices.length + 1}`,
        recipientId: memberId,
        type: 'email_assigned',
        title: 'Email assigned to you',
        message: `${this.name(this.actorId) ?? 'A colleague'} assigned you "${subject}".`,
        targetId: thread.id,
        createdAt: new Date().toISOString(),
        readAt: null,
        resolvedAt: null,
      });
    }
    return this.threadResponse(thread);
  }

  async tagThread(threadId: string, tagId: string, on: boolean): Promise<ThreadResponse> {
    const thread = this.readableThread(threadId);
    if (!on) {
      thread.tagIds = thread.tagIds.filter(id => id !== tagId);
    } else {
      if (!this.store.mail.tags.some(t => t.id === tagId)) throw new Error('Tag not found');
      if (!thread.tagIds.includes(tagId)) thread.tagIds.push(tagId);
    }
    return this.threadResponse(thread);
  }

  async createTag(name: string, color: TagColor): Promise<EmailTag> {
    const existing = this.store.mail.tags.find(t => t.name.toLowerCase() === name.toLowerCase());
    if (existing) return { ...existing };
    const tag: EmailTag = { id: `tag-${Date.now()}`, name, color, createdBy: this.actorId };
    this.store.mail.tags.push(tag);
    return { ...tag };
  }

  async deleteTag(tagId: string): Promise<void> {
    const tag = this.store.mail.tags.find(t => t.id === tagId);
    const { actor } = this.mailAccess();
    if (!tag || (tag.createdBy !== this.actorId && !canManageStaff(actor.role))) {
      throw new Error('Only the person who made this tag, or an Admin, can delete it');
    }
    this.store.mail.tags = this.store.mail.tags.filter(t => t.id !== tagId);
    for (const t of this.store.mail.threads) t.tagIds = t.tagIds.filter(id => id !== tagId);
  }

  private tags(): EmailTag[] {
    return [...this.store.mail.tags]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(t => ({ ...t }));
  }

  async loadThread(threadId: string): Promise<ThreadResponse> {
    return this.threadResponse(this.readableThread(threadId));
  }

  async markThreadRead(threadId: string) {
    this.readableThread(threadId).unread = false;
  }

  async linkThread(threadId: string, projectId: string | null): Promise<ThreadResponse> {
    const thread = this.readableThread(threadId);
    if (projectId === null) {
      Object.assign(thread, { projectId: null, clientId: null, linkSource: null });
    } else {
      const project = this.store.state.projects.find(p => p.id === projectId);
      if (!project) throw new Error('Project not found');
      Object.assign(thread, { projectId, clientId: project.clientId, linkSource: 'manual' });
    }
    return this.threadResponse(thread);
  }

  async replyToThread(threadId: string, input: ReplyInput): Promise<ThreadResponse> {
    const thread = this.readableThread(threadId);
    const mailbox = this.sendingMailbox(input.mailboxId);
    const earlier = this.messagesOf(thread.id);
    const reply = replyRecipients(earlier, mailbox.address, input.replyAll === true);
    const cc = addAddresses(reply.cc, input.cc, reply.to);
    const bcc = addAddresses([], input.bcc, [...reply.to, ...cc]);
    const subject = replySubject(earlier[earlier.length - 1]?.subject ?? '');
    this.send(thread, mailbox, reply.to, cc, bcc, subject, input.html, input.attachments ?? []);
    thread.unread = false;
    if (!thread.labels.includes('SENT')) thread.labels.push('SENT');
    if (!thread.mailboxIds.includes(mailbox.id)) thread.mailboxIds.push(mailbox.id);
    return this.threadResponse(thread);
  }

  /** Same label changes as Gmail, on the demo conversation (only if it's in your mailbox). */
  async threadAction(threadId: string, action: ThreadAction): Promise<ThreadResponse> {
    const thread = this.readableThread(threadId);
    const { readable } = this.mailAccess();
    if (!thread.mailboxIds.some(id => readable.has(id))) {
      throw new HttpError(
        400,
        "This conversation isn't in your mailbox, so it can't be changed here",
      );
    }
    const labels = new Set(thread.labels);
    if (action === 'trash') {
      labels.add('TRASH');
      labels.delete('INBOX');
    } else if (action === 'untrash') {
      labels.delete('TRASH');
      labels.add('INBOX');
    } else if (action === 'unread') {
      thread.unread = true;
    } else {
      const { add, remove } = ACTION_LABELS[action];
      add.forEach(l => labels.add(l));
      remove.forEach(l => labels.delete(l));
    }
    thread.labels = [...labels];
    return this.threadResponse(thread);
  }

  async composeEmail(input: ComposeInput): Promise<ThreadResponse> {
    const mailbox = this.sendingMailbox(input.mailboxId);
    const project = input.projectId
      ? this.store.state.projects.find(p => p.id === input.projectId)
      : null;
    if (input.projectId && !project) throw new Error('Project not found');
    const thread: DemoThread = {
      id: `thread-${Date.now()}-${this.store.mail.threads.length + 1}`,
      projectId: project?.id ?? null,
      clientId: project?.clientId ?? null,
      linkSource: project ? 'manual' : null,
      mailboxIds: [mailbox.id],
      unread: false,
      labels: ['SENT'],
      assignedTo: null,
      assignedBy: null,
      assignedAt: null,
      tagIds: [],
    };
    const asAddress = (email: string): EmailAddress => ({ name: '', email: email.trim() });
    // Validate before the thread exists, so a rejected email leaves nothing behind.
    this.send(
      thread,
      mailbox,
      input.to.map(asAddress),
      (input.cc ?? []).map(asAddress),
      (input.bcc ?? []).map(asAddress),
      input.subject.trim(),
      input.html,
      input.attachments ?? [],
    );
    this.store.mail.threads.push(thread);
    return this.threadResponse(thread);
  }

  async myMailboxes(): Promise<Mailbox[]> {
    return this.mailAccess().mailboxes;
  }

  async attachmentSource(attachmentId: string) {
    const { readable } = this.mailAccess();
    for (const m of this.store.mail.messages) {
      const a = m.attachments.find(x => x.id === attachmentId);
      const thread = this.store.mail.threads.find(t => t.id === m.threadId);
      if (a && thread && canReadThread(this.withInvolved(thread), readable, this.actorId)) {
        return {
          filename: a.filename,
          mimeType: a.mimeType,
          mailboxAddress: null,
          gmailMessageId: null,
          partId: null,
        };
      }
    }
    return null;
  }

  /** The member's view of the mailboxes, and which ones they may read. */
  private mailAccess() {
    const actor = this.store.state.members.find(m => m.id === this.actorId);
    if (!actor) throw new HttpError(401, 'Unknown demo user');
    // A personal mailbox kept out of the CRM (People & Roles) isn't there at all, as in live.
    const kept = this.store.mail.mailboxes.filter(
      m => m.kind !== 'personal' || !this.store.mailExclusions.has(m.address.toLowerCase()),
    );
    const mailboxes: Mailbox[] = kept.map(({ ownerId, readers, senders, ...m }) => ({
      ...m,
      // Own mailboxes and shared ones you were given; Admins don't read other people's mail.
      canRead: ownerId === actor.id || readers.includes(actor.id),
      canSend: ownerId === actor.id || senders.includes(actor.id),
    }));
    const readable = new Set(mailboxes.filter(m => m.canRead).map(m => m.id));
    return { actor, mailboxes, readable };
  }

  /** The thread, if this member may read it; otherwise 404 (don't reveal that it exists). */
  private readableThread(threadId: string): DemoThread {
    const { readable } = this.mailAccess();
    const thread = this.store.mail.threads.find(t => t.id === threadId);
    if (!thread || !canReadThread(this.withInvolved(thread), readable, this.actorId)) {
      throw new HttpError(404, 'Conversation not found');
    }
    return thread;
  }

  /** Your address and your linked accounts' (same as my_addresses in 0020). */
  private myAddresses(): string[] {
    const email = this.store.state.members.find(m => m.id === this.actorId)?.email?.toLowerCase();
    if (!email) return [];
    const linked = [...this.store.accountLinks]
      .filter(([, main]) => main === email)
      .map(([linkedEmail]) => linkedEmail);
    return [email, ...linked];
  }

  private withInvolved(thread: DemoThread) {
    return { ...thread, involved: isOnMessages(this.messagesOf(thread.id), this.myAddresses()) };
  }

  private sendingMailbox(mailboxId: string): Mailbox {
    const mailbox = this.mailAccess().mailboxes.find(m => m.id === mailboxId);
    if (!mailbox) throw new Error('Mailbox not found');
    return mailbox;
  }

  private messagesOf(threadId: string) {
    return this.store.mail.messages
      .filter(m => m.threadId === threadId)
      .sort((a, b) => a.sentAt.localeCompare(b.sentAt));
  }

  /** Validates, then records the email as sent (demo mode doesn't deliver anything). */
  private send(
    thread: DemoThread,
    mailbox: Mailbox,
    to: EmailAddress[],
    cc: EmailAddress[],
    bcc: EmailAddress[],
    subject: string,
    rawHtml: string,
    files: OutgoingAttachment[] = [],
  ) {
    const html = sanitizeComposedHtml(rawHtml);
    validateOutgoingEmail({
      mailbox,
      to: to.map(a => a.email),
      cc: cc.map(a => a.email),
      bcc: bcc.map(a => a.email),
      html,
      subject,
      internalDomains: this.store.mail.mailboxes.map(m => emailDomain(m.address)),
    });
    validateOutgoingAttachments(files);
    const message: EmailMessage = {
      id: `msg-${Date.now()}-${this.store.mail.messages.length + 1}`,
      threadId: thread.id,
      from: { name: mailbox.displayName, email: mailbox.address },
      to,
      cc,
      bcc,
      subject,
      sentAt: new Date().toISOString(),
      html,
      text: htmlToText(html),
      direction: 'outbound',
      sentById: this.actorId,
      // Demo mode keeps only the file names; nothing is delivered or stored.
      attachments: files.map((f, i) => ({
        id: `att-${Date.now()}-${i}`,
        filename: f.filename,
        mimeType: f.mimeType,
        sizeBytes: base64Bytes(f.data),
        inline: false,
        contentId: null,
      })),
    };
    this.store.mail.messages.push(message);
  }

  private summarize(thread: DemoThread, readable?: ReadonlySet<string>): ThreadSummary {
    const mine = readable ?? this.mailAccess().readable;
    const messages = this.messagesOf(thread.id);
    const latest = messages[messages.length - 1];
    const participants = new Map<string, EmailAddress>();
    for (const m of messages) {
      for (const a of [m.from, ...m.to, ...m.cc]) participants.set(a.email.toLowerCase(), a);
    }
    const involved = isOnMessages(messages, this.myAddresses());
    return {
      id: thread.id,
      subject: messages[0]?.subject ?? '(no subject)',
      snippet: (latest?.text || htmlToText(latest?.html ?? '')).replace(/\s+/g, ' ').slice(0, 160),
      from: latest?.from ?? { name: '', email: '' },
      participants: [...participants.values()],
      lastMessageAt: latest?.sentAt ?? new Date(0).toISOString(),
      messageCount: messages.length,
      unread: thread.unread,
      hasAttachments: messages.some(m => m.attachments.some(a => !a.inline)),
      projectId: thread.projectId,
      clientId: thread.clientId,
      linkSource: thread.linkSource,
      mailboxIds: [...thread.mailboxIds],
      involved,
      // Folders come from your own copies only.
      labels: thread.mailboxIds.some(id => mine.has(id)) ? [...thread.labels] : [],
      mine: thread.mailboxIds.some(id => mine.has(id)),
      assignedTo: thread.assignedTo,
      assignedBy: thread.assignedBy,
      assignedAt: thread.assignedAt,
      tagIds: [...thread.tagIds],
    };
  }

  private threadResponse(thread: DemoThread): ThreadResponse {
    return {
      thread: this.summarize(thread),
      messages: this.messagesOf(thread.id).map(m => ({
        ...m,
        html: sanitizeReceivedHtml(m.html),
        text: m.text || htmlToText(m.html),
      })),
    };
  }

  /** Demo photos are kept in memory as data URLs (no file storage in demo mode). */
  async setAvatar(image: Buffer, contentType: AvatarContentType) {
    const avatarUrl = `data:${contentType};base64,${image.toString('base64')}`;
    this.patchOwnMember({ avatarUrl });
    return avatarUrl;
  }

  async removeAvatar() {
    this.patchOwnMember({ avatarUrl: null });
  }

  /** Demo mode sends nothing; the switch is only remembered. */
  async setEmailAlerts(on: boolean) {
    this.patchOwnMember({ emailAlerts: on });
  }

  private patchOwnMember(changes: Partial<Member>) {
    const { state } = this.store;
    this.store.state = {
      ...state,
      members: state.members.map(m => (m.id === this.actorId ? { ...m, ...changes } : m)),
    };
  }
}
