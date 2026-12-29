/** Core CRM contracts. No React or network dependencies; all business rules are testable. */
export type Role = 'admin' | 'senior_pm' | 'pm' | 'production';
export type ProjectStatus = 'planning' | 'in_progress' | 'on_hold' | 'completed';
export type TaskStatus =
  | 'todo'
  | 'in_progress'
  | 'blocked'
  | 'in_review'
  | 'changes_requested'
  | 'qa_approved'
  | 'sent_to_client'
  | 'completed';
export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type Department =
  | 'PPC'
  | 'Email Marketing'
  | 'UI/UX Design'
  | 'Development'
  | 'SEO'
  | 'Content'
  | 'Video / Motion Design'
  | 'Other';
export type BillingType = 'one_time' | 'recurring';
export type NoticeType =
  | 'project_unassigned'
  | 'project_assigned'
  | 'task_assigned'
  | 'payment_received'
  | 'task_updated'
  | 'message_received'
  /** Someone gave you an email conversation (target: the conversation). */
  | 'email_assigned'
  /** A new comment on a task you're on (assignee, creator, its PM, or you commented). */
  | 'task_comment'
  /** Someone @mentioned you in a task comment. */
  | 'task_mention'
  /** A task of yours is due tomorrow, due today, or overdue (sent at 9:00 company time). */
  | 'task_due';

export interface Member {
  id: string;
  name: string;
  role: Role;
  department?: string;
  email?: string;
  /** Job title from Google Workspace, e.g. "CEO". Display only: the role decides permissions. */
  jobTitle?: string;
  /**
   * True once the Google Workspace directory sync manages this person: role, department and
   * job title then come from Google and can't be edited in the CRM.
   */
  managedByGoogle?: boolean;
  /** Profile photo URL, visible to every team member. Null/absent → show initials. */
  avatarUrl?: string | null;
  /** Their notifications are also emailed to them (on unless they turned it off). */
  emailAlerts?: boolean;
}
export interface Client {
  id: string;
  legalName: string;
  brandName: string;
  summary: string;
  /** Who added it. */
  createdBy?: string | null;
  /** Who last edited it, and when. */
  updatedBy?: string | null;
  updatedAt?: string | null;
}
export interface Project {
  id: string;
  name: string;
  clientId: string;
  category: Department;
  description: string;
  budgetUsd: number | null;
  pmId: string | null;
  createdBy: string;
  status: ProjectStatus;
  receivedAt: string;
  plannedStart: string | null;
  startedAt: string | null;
  dueDate: string | null;
  assignedBy: string | null;
  assignedAt: string | null;
  source: 'manual' | 'payment_portal';
  portalPaymentId: string | null;
  /** Who last edited it, and when. */
  updatedBy?: string | null;
  updatedAt?: string | null;
}
export interface Task {
  id: string;
  title: string;
  projectId: string;
  assigneeId: string;
  createdBy: string;
  requestedBy: string;
  purpose: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  receivedAt: string;
  plannedStart: string | null;
  startedAt: string | null;
  dueDate: string | null;
  /** SEO tasks: what kind of work it is (SEO_TASK_TYPES), and for link building which kind. */
  taskType?: TaskType | null;
  taskSubtype?: LinkBuildingType | null;
}
export interface Activity {
  id: string;
  taskId: string;
  actorId: string;
  /** `edited`: details changed (title, due date, assignee…), written by the database. */
  type: 'created' | 'comment' | 'status_changed' | 'edited';
  message: string;
  createdAt: string;
}
export interface Notice {
  id: string;
  recipientId: string;
  type: NoticeType;
  title: string;
  message: string;
  targetId: string;
  createdAt: string;
  readAt: string | null;
  resolvedAt: string | null;
}
export interface Payment {
  id: string;
  externalId: string;
  clientId: string;
  projectId: string | null;
  amount: number;
  currency: string;
  billing: BillingType;
  occurredAt: string;
}
export interface CRMState {
  members: Member[];
  clients: Client[];
  projects: Project[];
  tasks: Task[];
  activities: Activity[];
  notices: Notice[];
  payments: Payment[];
}
export interface ProjectInput {
  name: string;
  clientId: string;
  category: Department;
  description?: string;
  budgetUsd?: number | null;
  pmId?: string | null;
  plannedStart?: string | null;
  dueDate?: string | null;
}
export interface TaskInput {
  title: string;
  projectId: string;
  assigneeId: string;
  requestedBy?: string;
  purpose?: string;
  description?: string;
  priority?: Priority;
  dueDate?: string | null;
  plannedStart?: string | null;
  taskType?: TaskType | null;
  taskSubtype?: LinkBuildingType | null;
}
export interface ClientInput {
  legalName: string;
  brandName: string;
  summary: string;
}

/** Changes to a project; leave out what stays the same. Dates and budget: null clears them. */
export interface ProjectUpdate {
  name?: string;
  category?: Department;
  description?: string;
  budgetUsd?: number | null;
  status?: ProjectStatus;
  plannedStart?: string | null;
  dueDate?: string | null;
  /** Hand the project to another PM (Admins and Senior PMs). */
  pmId?: string;
}

/** Changes to a task; leave out what stays the same. Dates: null clears them. */
export interface TaskUpdate {
  title?: string;
  description?: string;
  requestedBy?: string;
  purpose?: string;
  priority?: Priority;
  plannedStart?: string | null;
  dueDate?: string | null;
  assigneeId?: string;
  /** null clears it. A subtype only goes with Link building. */
  taskType?: TaskType | null;
  taskSubtype?: LinkBuildingType | null;
}

/** Changes to a client; leave out what stays the same. */
export interface ClientUpdate {
  legalName?: string;
  brandName?: string;
  summary?: string;
}
export interface PaidEvent {
  externalId: string;
  clientId: string;
  amount: number;
  currency: string;
  billing: BillingType;
  occurredAt: string;
  projectId?: string | null;
}

export const DEPARTMENTS: Department[] = [
  'PPC',
  'Email Marketing',
  'UI/UX Design',
  'Development',
  'SEO',
  'Content',
  'Video / Motion Design',
  'Other',
];
/** Teams a staff member can belong to: the project departments plus Management. */
export type StaffDepartment = 'Management' | Department;
export const STAFF_DEPARTMENTS: StaffDepartment[] = ['Management', ...DEPARTMENTS];
export const ROLES: Role[] = ['admin', 'senior_pm', 'pm', 'production'];

/** What an Admin may change about a staff member. Omitted fields stay as they are. */
export interface MemberUpdate {
  role?: Role;
  /** null clears the department. */
  department?: StaffDepartment | null;
}

export const TASK_STATUSES: TaskStatus[] = [
  'todo',
  'in_progress',
  'blocked',
  'in_review',
  'changes_requested',
  'qa_approved',
  'sent_to_client',
  'completed',
];

// ─── Task types (SEO) and the review steps ──────────────────────────────────
export type TaskType =
  | 'keyword_research'
  | 'seo_audit'
  | 'on_page'
  | 'meta_tags'
  | 'sitemap'
  | 'link_building'
  | 'weekly_report'
  | 'technical_fixes';
export type LinkBuildingType =
  | 'editorial'
  | 'pr'
  | 'guest_post'
  | 'link_insertion'
  | 'directory'
  | 'ugc'
  | 'link_exchange'
  | 'paid_link';
/** Same lists as tasks_task_type_valid / tasks_task_subtype_valid in 0024_task_review.sql. */
export const SEO_TASK_TYPES: { value: TaskType; label: string }[] = [
  { value: 'keyword_research', label: 'Keyword research' },
  { value: 'seo_audit', label: 'SEO audit' },
  { value: 'on_page', label: 'On-page optimization' },
  { value: 'meta_tags', label: 'Meta tags' },
  { value: 'sitemap', label: 'Sitemap' },
  { value: 'link_building', label: 'Link building' },
  { value: 'weekly_report', label: 'Weekly report' },
  { value: 'technical_fixes', label: 'Technical fixes' },
];
export const LINK_BUILDING_TYPES: { value: LinkBuildingType; label: string }[] = [
  { value: 'editorial', label: 'Editorial' },
  { value: 'pr', label: 'PR' },
  { value: 'guest_post', label: 'Guest post' },
  { value: 'link_insertion', label: 'Link insertion' },
  { value: 'directory', label: 'Directory' },
  { value: 'ugc', label: 'UGC links' },
  { value: 'link_exchange', label: 'Link exchange' },
  { value: 'paid_link', label: 'Paid link' },
];
/** Departments whose projects get a task type list. */
export const typedTaskDepartment = (category: string | null | undefined) => category === 'SEO';
/** "Link building · Guest post", "Keyword research", or '' when there's no type. */
export function taskTypeLabel(task: Pick<Task, 'taskType' | 'taskSubtype'>): string {
  const type = SEO_TASK_TYPES.find(t => t.value === task.taskType)?.label;
  if (!type) return '';
  const sub = LINK_BUILDING_TYPES.find(t => t.value === task.taskSubtype)?.label;
  return sub ? `${type} · ${sub}` : type;
}
function validateTaskType(
  type: TaskType | null | undefined,
  sub: LinkBuildingType | null | undefined,
) {
  if (type != null && !SEO_TASK_TYPES.some(t => t.value === type))
    throw new Error('Unknown task type');
  if (sub != null) {
    if (type !== 'link_building') throw new Error('Only link building tasks have a link type');
    if (!LINK_BUILDING_TYPES.some(t => t.value === sub)) throw new Error('Unknown link type');
  }
}

/**
 * The assignee has handed the work over (it's with the reviewer, the client, or done), so it
 * no longer counts as late on their side and gets no due-date reminders.
 */
export const DELIVERED_STATUSES: readonly string[] = [
  'in_review',
  'qa_approved',
  'sent_to_client',
  'completed',
];
/** Steps that review someone's work (or follow the review). */
export const REVIEW_STATUSES: readonly TaskStatus[] = [
  'changes_requested',
  'qa_approved',
  'sent_to_client',
  'completed',
];
/** Projects where the work must be reviewed before it goes to the client. */
export const reviewRequired = (category: string | null | undefined) => category === 'SEO';
/**
 * Same rule as guard_task_review in 0024_task_review.sql: on SEO projects, Production (SEO
 * Executives) submit their work for review; a Manager approves it, asks for changes, sends it
 * to the client and completes it.
 */
export const canSetTaskStatus = (
  role: Role,
  projectCategory: string | null | undefined,
  status: TaskStatus,
) =>
  !(role === 'production' && reviewRequired(projectCategory) && REVIEW_STATUSES.includes(status));

/**
 * Who reviews a task in review: the project's PM and the task's creator (not the assignee),
 * or the department's Senior PMs when the project has no PM.
 */
export function isTaskReviewer(
  member: Pick<Member, 'id' | 'role' | 'department'>,
  task: Pick<Task, 'createdBy' | 'assigneeId'>,
  project: Pick<Project, 'pmId' | 'category'> | undefined,
): boolean {
  if (!project || member.id === task.assigneeId) return false;
  if (project.pmId === member.id || task.createdBy === member.id) return true;
  return !project.pmId && member.role === 'senior_pm' && member.department === project.category;
}
/** Approved work goes to the department's Senior PMs to send to the client. */
export const sendsToClient = (
  member: Pick<Member, 'role' | 'department'>,
  project: Pick<Project, 'category'> | undefined,
) => Boolean(project) && member.role === 'senior_pm' && member.department === project!.category;
export const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'urgent'];
export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Admin',
  senior_pm: 'Senior PM',
  pm: 'Project Manager',
  production: 'Production',
};
export const formatStatus = (value: string) =>
  value.replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
export const canCreateProject = (_role: Role) => true;
export const canCreateTask = (_role: Role) => true;
export const canSelectPM = (role: Role) => role !== 'production';
export const canAssignPendingPM = (role: Role) => role === 'admin' || role === 'senior_pm';
export const canManageStaff = (role: Role) => role === 'admin';
const isManagerRole = (role: Role) => role === 'admin' || role === 'senior_pm';

/**
 * Editing is open: every staff member can edit any project, task or client (0017_open_editing.sql).
 * Accountability comes from the record (task history, "last edited by"), not restrictions. The one
 * exception is handing a project to another PM, which is part of the PM assignment process.
 */
export const canReassignProjectPM = (role: Role) => isManagerRole(role);

/** "15 Dec 2026", or "no date" (dates are YYYY-MM-DD). */
export const dayLabel = (day: string | null | undefined) =>
  day
    ? new Date(`${day.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : 'no date';

/** The company's time zone: due-date reminders go out at 9:00 here. */
export const COMPANY_TIME_ZONE = 'Asia/Karachi';

/** Today's date (YYYY-MM-DD) in the company's time zone. */
export const companyToday = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: COMPANY_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

/** A YYYY-MM-DD date moved by some days. */
export const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day.slice(0, 10)}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);

export type DueReminderKind = 'due_tomorrow' | 'due_today' | 'overdue';

/** Overdue reminders are only sent this many days late (so a missed day still gets one). */
const OVERDUE_CATCH_UP_DAYS = 3;

export interface DueReminder {
  taskId: string;
  kind: DueReminderKind;
  dueDate: string;
  notices: { recipientId: string; title: string; message: string }[];
}

/**
 * Today's due-date reminders, each once per task and due date (`sent` holds
 * "taskId|kind|dueDate" of those already sent; moving the due date starts again):
 *   the day before   → the assignee: "Due tomorrow"
 *   the due date     → the assignee: "Due today"
 *   the day after    → the assignee and the project's PM: "Task overdue"
 * Completed tasks are skipped, and so are people without CRM access (`active`).
 */
export function planDueReminders(input: {
  today: string;
  tasks: Pick<Task, 'id' | 'title' | 'status' | 'dueDate' | 'assigneeId' | 'projectId'>[];
  pmByProject: ReadonlyMap<string, string | null>;
  names: ReadonlyMap<string, string>;
  active: ReadonlySet<string>;
  sent: ReadonlySet<string>;
}): DueReminder[] {
  const { today, sent, active } = input;
  const reminders: DueReminder[] = [];
  for (const t of input.tasks) {
    const due = t.dueDate?.slice(0, 10);
    if (!due || DELIVERED_STATUSES.includes(t.status)) continue;
    const kind: DueReminderKind | null =
      due === addDays(today, 1)
        ? 'due_tomorrow'
        : due === today
          ? 'due_today'
          : due < today && due >= addDays(today, -OVERDUE_CATCH_UP_DAYS)
            ? 'overdue'
            : null;
    if (!kind || sent.has(`${t.id}|${kind}|${due}`)) continue;
    const day = dayLabel(due);
    const notices: DueReminder['notices'] = [];
    const add = (recipientId: string | null | undefined, title: string, message: string) => {
      if (
        recipientId &&
        active.has(recipientId) &&
        !notices.some(n => n.recipientId === recipientId)
      )
        notices.push({ recipientId, title, message });
    };
    if (kind === 'due_tomorrow') {
      add(t.assigneeId, 'Due tomorrow', `"${t.title}" is due tomorrow (${day}).`);
    } else if (kind === 'due_today') {
      add(t.assigneeId, 'Due today', `"${t.title}" is due today (${day}).`);
    } else {
      add(t.assigneeId, 'Task overdue', `"${t.title}" was due ${day} and isn't completed yet.`);
      const who = input.names.get(t.assigneeId) ?? 'the assignee';
      add(
        input.pmByProject.get(t.projectId),
        'Task overdue',
        `"${t.title}" (${who}) was due ${day} and isn't completed yet.`,
      );
    }
    reminders.push({ taskId: t.id, kind, dueDate: due, notices });
  }
  return reminders;
}

/**
 * The company's Google Workspace domains: the only accounts that may sign in.
 * Keep in step with the workspace_domains table (0004_google_workspace_staff.sql).
 */
export const WORKSPACE_DOMAINS = [
  { domain: 'dabaran.com', label: 'Dabaran', canEmailClients: true },
  { domain: 'kinetic-flow.com', label: 'Kinetic Flow', canEmailClients: true },
] as const;
export type WorkspaceDomain = (typeof WORKSPACE_DOMAINS)[number]['domain'];

/** The lower-case domain of an email address, or '' when there is none. */
export const emailDomain = (email: string | null | undefined) => {
  const at = (email ?? '').lastIndexOf('@');
  return at < 0
    ? ''
    : (email ?? '')
        .slice(at + 1)
        .trim()
        .toLowerCase();
};
/** True for an account on one of the company's Google Workspace domains. */
export const isCompanyEmail = (email: string | null | undefined) =>
  WORKSPACE_DOMAINS.some(w => w.domain === emailDomain(email));
/**
 * What each role may do (Figma A04 "Role capabilities"). Built from the same rule functions the
 * app and API enforce, so the page can't drift from the real permissions.
 */
export const ROLE_CAPABILITIES: { label: string; allowed: (role: Role) => boolean }[] = [
  { label: 'View all projects & budgets', allowed: () => true },
  { label: 'Create projects', allowed: canCreateProject },
  { label: 'Select PM during project creation', allowed: canSelectPM },
  { label: 'Assign PM to unowned project', allowed: canAssignPendingPM },
  { label: 'Create and assign tasks', allowed: canCreateTask },
  { label: 'Update own task progress', allowed: () => true },
  { label: 'Edit any project, task or client (every change is recorded)', allowed: () => true },
  { label: 'Change task and project status', allowed: () => true },
  { label: 'Hand a project to another PM', allowed: canReassignProjectPM },
  { label: 'Manage staff, integrations & audit log', allowed: canManageStaff },
];

/**
 * A person on the People & Roles page.
 * `active`         signed in, has CRM access
 * `deactivated`    suspended in Google, in no CRM group, or switched off
 * `not_signed_in`  in the Google directory but hasn't signed in to the CRM yet
 */
export type StaffStatus = 'active' | 'deactivated' | 'not_signed_in';
export const STAFF_STATUS_LABEL: Record<StaffStatus, string> = {
  active: 'Active',
  deactivated: 'Deactivated',
  not_signed_in: 'Not signed in yet',
};
export interface StaffRecord {
  /** Profile id, or `directory:<email>` for someone who hasn't signed in yet. */
  id: string;
  name: string;
  email: string | null;
  /** null = in no CRM Google Group. */
  role: Role | null;
  department: string | null;
  jobTitle: string | null;
  avatarUrl: string | null;
  status: StaffStatus;
  managedByGoogle: boolean;
  /**
   * Their Gmail may be imported into the CRM. False when an Admin keeps it out (e.g. a
   * director's mailbox with sensitive mail).
   */
  mailImport: boolean;
  /** Their other accounts linked to this one (same person, e.g. their kinetic-flow.com address). */
  linkedAccounts: string[];
}

/**
 * Accounts on the two Workspaces with the same Employee ID in Google Admin: probably one
 * person. An Admin approves the link once in People & Roles.
 */
export interface AccountLinkSuggestion {
  employeeId: string;
  accounts: { email: string; name: string; role: Role | null; status: StaffStatus }[];
  /** Which account the CRM suggests as the main one (it keeps the person's role and records). */
  suggestedMain: string;
}

/** One Google account as the link suggestions need it. */
export interface LinkCandidate {
  email: string;
  name: string;
  employeeId: string | null;
  role: Role | null;
  status: StaffStatus;
  suspended: boolean;
}

/**
 * Groups of accounts that share an Employee ID and aren't fully linked yet. The main account
 * is one that already has others linked to it, else the one with the strongest CRM role, then
 * one that has signed in, then the first Workspace domain (dabaran.com).
 */
export function suggestAccountLinks(
  candidates: LinkCandidate[],
  links: { linkedEmail: string; mainEmail: string }[],
): AccountLinkSuggestion[] {
  const linked = new Set(links.map(l => l.linkedEmail.toLowerCase()));
  const mains = new Set(links.map(l => l.mainEmail.toLowerCase()));
  const groups = new Map<string, LinkCandidate[]>();
  for (const c of candidates) {
    const id = c.employeeId?.trim().toLowerCase();
    if (!id || c.suspended || linked.has(c.email.toLowerCase())) continue;
    groups.set(id, [...(groups.get(id) ?? []), c]);
  }
  const strength = (r: Role | null) => (r ? ROLES.length - ROLES.indexOf(r) : 0);
  const domainOrder = (email: string) => {
    const i = WORKSPACE_DOMAINS.findIndex(w => w.domain === emailDomain(email));
    return i < 0 ? WORKSPACE_DOMAINS.length : i;
  };
  const suggestions: AccountLinkSuggestion[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const ranked = [...group].sort(
      (a, b) =>
        Number(mains.has(b.email.toLowerCase())) - Number(mains.has(a.email.toLowerCase())) ||
        strength(b.role) - strength(a.role) ||
        Number(b.status === 'active') - Number(a.status === 'active') ||
        domainOrder(a.email) - domainOrder(b.email) ||
        a.email.localeCompare(b.email),
    );
    suggestions.push({
      employeeId: group[0].employeeId!.trim(),
      accounts: ranked.map(({ email, name, role, status }) => ({ email, name, role, status })),
      suggestedMain: ranked[0].email,
    });
  }
  return suggestions.sort((a, b) => a.accounts[0].name.localeCompare(b.accounts[0].name));
}

/** Sensitive changes recorded in the audit log (Figma A11). */
export type AuditAction =
  | 'role_changed'
  | 'department_changed'
  | 'access_removed'
  | 'access_restored'
  | 'pm_assigned'
  | 'pm_reassigned'
  | 'project_created'
  | 'payment_recorded'
  | 'mail_import_off'
  | 'mail_import_on'
  | 'accounts_linked'
  | 'accounts_unlinked'
  | 'mailbox_access_changed'
  | 'mailbox_removed';
export const AUDIT_ACTION_LABEL: Record<AuditAction, string> = {
  role_changed: 'Staff role changed',
  department_changed: 'Department changed',
  access_removed: 'CRM access removed',
  access_restored: 'CRM access restored',
  pm_assigned: 'Project manager assigned',
  pm_reassigned: 'Project manager reassigned',
  project_created: 'Project created',
  payment_recorded: 'Payment recorded',
  mail_import_off: 'Gmail kept out of the CRM',
  mail_import_on: 'Gmail import allowed again',
  accounts_linked: 'Accounts linked',
  accounts_unlinked: 'Accounts unlinked',
  mailbox_access_changed: 'Shared mailbox access changed',
  mailbox_removed: 'Shared mailbox removed',
};
export const AUDIT_ACTIONS = Object.keys(AUDIT_ACTION_LABEL) as AuditAction[];
export interface AuditEntry {
  id: string;
  at: string;
  action: AuditAction;
  /** null = a system change, e.g. the Google Workspace directory sync. */
  actorId: string | null;
  actorName: string;
  /** What changed, as it was named at the time, e.g. "Northstar · Website". */
  target: string;
  /** Extra detail, e.g. "Production → Project Manager". */
  detail: string;
}

/**
 * The Google Groups that give CRM roles, one set per Workspace domain: crm-admins@dabaran.com …
 * Someone in several gets the highest role. Someone in none has no CRM access.
 */
export const CRM_ROLE_GROUPS: Record<Role, string> = {
  admin: 'crm-admins',
  senior_pm: 'crm-senior-pms',
  pm: 'crm-pms',
  production: 'crm-production',
};
export const crmGroupEmail = (role: Role, domain: string) => `${CRM_ROLE_GROUPS[role]}@${domain}`;

/** One person whose CRM access a directory sync changes (or would change, in a preview). */
export interface DirectorySyncChange {
  email: string;
  name: string;
  /** null = hasn't signed in to the CRM yet. */
  before: { role: Role; active: boolean } | null;
  after: { role: Role | null; active: boolean };
  /** Other differences, e.g. "Job title: – → SEO Lead". */
  details: string[];
}

export interface DirectorySyncReport {
  domain: string;
  /** false = preview only. */
  applied: boolean;
  /** Accounts in Google's directory. */
  people: number;
  /** Active people per CRM role after the sync. */
  roles: Record<Role, number>;
  /** In no CRM group (no CRM access). */
  noRole: number;
  /** Who they are (not suspended), so an Admin can add the right ones to a group. */
  withoutRole: { email: string; name: string }[];
  suspended: number;
  /** CRM groups that don't exist in this Workspace yet. */
  missingGroups: string[];
  changes: DirectorySyncChange[];
  /** Accounts deleted in Google since the last sync; they lose CRM access. */
  removed: string[];
}

/** "dabaran.com or kinetic-flow.com", for messages. */
export const COMPANY_DOMAINS_TEXT = WORKSPACE_DOMAINS.map(w => w.domain).join(' or ');
export const normalized = (s: string) =>
  s
    .trim()
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
export const dueState = (
  dueDate: string | null,
  status: string,
  now = new Date(),
): 'overdue' | 'due_soon' | 'on_track' => {
  if (!dueDate || DELIVERED_STATUSES.includes(status)) return 'on_track';
  const due = new Date(`${dueDate.slice(0, 10)}T23:59:59`);
  if (due.getTime() < now.getTime()) return 'overdue';
  if (due.getTime() - now.getTime() <= 7 * 864e5) return 'due_soon';
  return 'on_track';
};
const id = () =>
  globalThis.crypto?.randomUUID?.() || `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const nowIso = () => new Date().toISOString();
const who = (state: CRMState, actorId: string) => {
  const member = state.members.find(x => x.id === actorId);
  if (!member) throw new Error('Unknown member');
  return member;
};
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const notify = (
  state: CRMState,
  recipientId: string,
  type: NoticeType,
  title: string,
  message: string,
  targetId: string,
) => {
  state.notices.unshift({
    id: id(),
    recipientId,
    type,
    title,
    message,
    targetId,
    createdAt: nowIso(),
    readAt: null,
    resolvedAt: null,
  });
};
export function findSimilarProjects(
  state: CRMState,
  input: Pick<ProjectInput, 'name' | 'clientId'>,
): Project[] {
  const name = normalized(input.name);
  const tokens = new Set(name.split(' '));
  return state.projects.filter(
    p =>
      p.clientId === input.clientId &&
      (normalized(p.name) === name ||
        normalized(p.name).includes(name) ||
        [...tokens].filter(t => t.length > 2 && normalized(p.name).includes(t)).length >= 2),
  );
}
export function findSimilarTasks(
  state: CRMState,
  input: Pick<TaskInput, 'title' | 'projectId'>,
): Task[] {
  const name = normalized(input.title);
  const tokens = new Set(name.split(' '));
  return state.tasks.filter(
    t =>
      t.projectId === input.projectId &&
      (normalized(t.title) === name ||
        [...tokens].filter(word => word.length > 3 && normalized(t.title).includes(word)).length >=
          2),
  );
}
/** Input checks that need no stored data — shared by the demo store and the live API. */
export function validateProjectInput(input: ProjectInput): void {
  if (!input.name.trim() || !input.clientId || !input.category)
    throw new Error('Project name, client and department are required');
  if (!DEPARTMENTS.includes(input.category)) throw new Error('Unknown department');
  if (input.budgetUsd != null && (!Number.isFinite(input.budgetUsd) || input.budgetUsd < 0))
    throw new Error('Invalid budget');
  if (input.dueDate && input.plannedStart && input.dueDate < input.plannedStart)
    throw new Error('Due date must follow planned start');
}
/** Input checks that need no stored data — shared by the demo store and the live API. */
export function validateTaskInput(input: TaskInput): void {
  if (!input.title.trim() || !input.projectId || !input.assigneeId)
    throw new Error('Task, project and assignee are required');
  if (input.priority && !PRIORITIES.includes(input.priority)) throw new Error('Unknown priority');
  if (input.plannedStart && input.dueDate && input.plannedStart > input.dueDate)
    throw new Error('Due date must follow start date');
  validateTaskType(input.taskType, input.taskSubtype);
}
export function validateClientInput(input: ClientInput): void {
  if (!input.legalName.trim()) throw new Error('Client legal name is required');
}
/**
 * Checks an Admin's staff change. Only Admins manage staff, and an Admin cannot change their
 * own role (so the workspace can't lose its last Admin by accident).
 */
export function validateMemberUpdate(actor: Member, target: Member, changes: MemberUpdate): void {
  const memberId = target.id;
  if (!canManageStaff(actor.role)) throw new Error('Only an Admin can change staff details');
  if (changes.role === undefined && changes.department === undefined)
    throw new Error('Nothing to update');
  if (target.managedByGoogle)
    throw new Error(
      `${target.name}'s role and department are managed in Google Workspace. Change them there.`,
    );
  if (changes.role !== undefined && !ROLES.includes(changes.role)) throw new Error('Unknown role');
  if (
    changes.department !== undefined &&
    changes.department !== null &&
    !STAFF_DEPARTMENTS.includes(changes.department)
  )
    throw new Error('Unknown department');
  if (memberId === actor.id && changes.role !== undefined && changes.role !== actor.role)
    throw new Error('You cannot change your own role');
}

export function updateMember(
  state: CRMState,
  actorId: string,
  memberId: string,
  changes: MemberUpdate,
): { state: CRMState; member: Member } {
  const target = state.members.find(m => m.id === memberId);
  if (!target) throw new Error('Staff member not found');
  validateMemberUpdate(who(state, actorId), target, changes);
  const next = clone(state);
  const member = next.members.find(m => m.id === memberId)!;
  if (changes.role !== undefined) member.role = changes.role;
  if (changes.department !== undefined) member.department = changes.department ?? undefined;
  return { state: next, member };
}

export function createClient(
  state: CRMState,
  actorId: string,
  input: ClientInput,
): { state: CRMState; client: Client } {
  who(state, actorId);
  validateClientInput(input);
  const next = clone(state);
  const client: Client = {
    id: id(),
    legalName: input.legalName,
    brandName: input.brandName,
    summary: input.summary,
    createdBy: actorId,
  };
  next.clients.unshift(client);
  return { state: next, client };
}
export function createProject(
  state: CRMState,
  actorId: string,
  input: ProjectInput,
): { state: CRMState; project: Project; duplicates: Project[] } {
  const actor = who(state, actorId);
  validateProjectInput(input);
  if (!state.clients.some(c => c.id === input.clientId)) throw new Error('Client not found');
  if (
    input.pmId &&
    canSelectPM(actor.role) &&
    !state.members.some(u => u.id === input.pmId && u.role === 'pm')
  )
    throw new Error('Project manager must have PM role');
  const next = clone(state);
  const duplicates = findSimilarProjects(next, input);
  const pmId = canSelectPM(actor.role) ? input.pmId || null : null;
  const project: Project = {
    id: id(),
    name: input.name.trim(),
    clientId: input.clientId,
    category: input.category,
    description: input.description || '',
    budgetUsd: input.budgetUsd ?? null,
    pmId,
    createdBy: actor.id,
    status: 'planning',
    receivedAt: nowIso(),
    plannedStart: input.plannedStart || null,
    startedAt: null,
    dueDate: input.dueDate || null,
    assignedBy: pmId ? actor.id : null,
    assignedAt: pmId ? nowIso() : null,
    source: 'manual',
    portalPaymentId: null,
  };
  next.projects.unshift(project);
  if (!pmId) {
    for (const senior of next.members.filter(x => x.role === 'senior_pm'))
      notify(
        next,
        senior.id,
        'project_unassigned',
        'Project needs a PM',
        `${actor.name} created ${project.name}; assign a project manager.`,
        project.id,
      );
  }
  return { state: next, project, duplicates };
}
export type PMDecision = {
  state: CRMState;
  status: 'assigned' | 'already_assigned';
  project: Project;
  assignedBy: Member | null;
  assignedTo: Member | null;
};
export function assignPendingPM(
  state: CRMState,
  actorId: string,
  projectId: string,
  pmId: string,
): PMDecision {
  const actor = who(state, actorId);
  if (!canAssignPendingPM(actor.role))
    throw new Error('Only Admin or Senior PM may resolve unassigned projects');
  const next = clone(state),
    project = next.projects.find(x => x.id === projectId);
  if (!project) throw new Error('Project not found');
  const assignedTo = next.members.find(x => x.id === pmId && x.role === 'pm');
  if (!assignedTo) throw new Error('Select a valid Project Manager');
  if (project.pmId) {
    return {
      state: next,
      status: 'already_assigned',
      project,
      assignedBy: next.members.find(x => x.id === project.assignedBy) || null,
      assignedTo: next.members.find(x => x.id === project.pmId) || null,
    };
  }
  project.pmId = pmId;
  project.assignedBy = actorId;
  project.assignedAt = nowIso();
  for (const n of next.notices.filter(
    x => x.type === 'project_unassigned' && x.targetId === projectId && !x.resolvedAt,
  ))
    n.resolvedAt = nowIso();
  notify(
    next,
    assignedTo.id,
    'project_assigned',
    'You have a new project',
    `${actor.name} assigned ${project.name} to you.`,
    project.id,
  );
  return { state: next, status: 'assigned', project, assignedBy: actor, assignedTo };
}
export function createTask(
  state: CRMState,
  actorId: string,
  input: TaskInput,
): { state: CRMState; task: Task; duplicates: Task[] } {
  const actor = who(state, actorId);
  validateTaskInput(input);
  if (!state.projects.some(x => x.id === input.projectId)) throw new Error('Project not found');
  if (!state.members.some(x => x.id === input.assigneeId)) throw new Error('Assignee not found');
  const next = clone(state);
  const duplicates = findSimilarTasks(next, input);
  const task: Task = {
    id: id(),
    title: input.title.trim(),
    projectId: input.projectId,
    assigneeId: input.assigneeId,
    createdBy: actorId,
    requestedBy: input.requestedBy || '',
    purpose: input.purpose || '',
    description: input.description || '',
    priority: input.priority || 'medium',
    status: 'todo',
    receivedAt: nowIso(),
    plannedStart: input.plannedStart || null,
    startedAt: null,
    dueDate: input.dueDate || null,
    taskType: input.taskType ?? null,
    taskSubtype: input.taskType === 'link_building' ? (input.taskSubtype ?? null) : null,
  };
  next.tasks.unshift(task);
  next.activities.unshift({
    id: id(),
    taskId: task.id,
    actorId,
    type: 'created',
    message: 'Created the task',
    createdAt: nowIso(),
  });
  if (task.assigneeId !== actorId)
    notify(
      next,
      task.assigneeId,
      'task_assigned',
      'Task assigned to you',
      `${actor.name} assigned ${task.title}`,
      task.id,
    );
  return { state: next, task, duplicates };
}
/** The words the app shows for each task status. */
export const TASK_STATUS_WORDS: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  blocked: 'Blocked',
  in_review: 'In review',
  changes_requested: 'Changes requested',
  qa_approved: 'QA approved',
  sent_to_client: 'Sent to client',
  completed: 'Completed',
};

/**
 * Same rule as task_status_audit in 0024_task_review.sql: the task's assignee, its creator and
 * the project's PM are told, never the person who changed it. Approved work also goes to the
 * department's Senior PMs (and work in review does when the project has no PM). An unread
 * earlier status alert for the task is replaced by the new one.
 */
function notifyStatusChange(state: CRMState, actor: Member, task: Task, previous: TaskStatus) {
  const project = state.projects.find(p => p.id === task.projectId);
  const pmId = project?.pmId ?? null;
  for (const n of state.notices) {
    if (n.targetId === task.id && n.type === 'task_updated' && !n.readAt && !n.resolvedAt) {
      n.resolvedAt = nowIso();
    }
  }
  const seniors =
    task.status === 'qa_approved' || (task.status === 'in_review' && !pmId)
      ? state.members
          .filter(m => m.role === 'senior_pm' && m.department === project?.category)
          .map(m => m.id)
      : [];
  const titles: Partial<Record<TaskStatus, string>> = {
    in_review: 'Ready for review',
    changes_requested: 'Changes requested',
    qa_approved: 'Ready for client',
    sent_to_client: 'Sent to client',
    completed: 'Task completed',
  };
  const title = titles[task.status] ?? 'Task status changed';
  const messages: Partial<Record<TaskStatus, string>> = {
    in_review: `${actor.name} submitted "${task.title}" for review.`,
    changes_requested: `${actor.name} asked for changes on "${task.title}".`,
    qa_approved: `${actor.name} approved "${task.title}". It's ready to send to the client.`,
    sent_to_client: `${actor.name} sent "${task.title}" to the client.`,
  };
  const message =
    messages[task.status] ??
    `${actor.name} moved "${task.title}" from ${TASK_STATUS_WORDS[previous]} to ${TASK_STATUS_WORDS[task.status]}.`;
  const people = new Set([task.assigneeId, task.createdBy, pmId, ...seniors]);
  for (const recipientId of people) {
    if (!recipientId || recipientId === actor.id) continue;
    if (!state.members.some(m => m.id === recipientId)) continue;
    // "Ready for client" is for the Senior PMs who send it; the others see "QA approved".
    const own =
      task.status === 'qa_approved' && !seniors.includes(recipientId) ? 'QA approved' : title;
    notify(state, recipientId, 'task_updated', own, message, task.id);
  }
}
/**
 * @mentions in comments are stored as `@[Name](member id)`, so a name change or two people
 * with the same name can't send the alert to the wrong person. Shown as "@Name".
 */
export const MENTION_RE = /@\[([^\]\n]{1,80})\]\(([A-Za-z0-9-]{1,64})\)/g;
export const mentionToken = (m: Pick<Member, 'id' | 'name'>) =>
  `@[${m.name.replace(/[\]\n]/g, ' ').trim()}](${m.id})`;
/** The member ids mentioned in a comment, once each, in order. */
export function mentionedIds(text: string): string[] {
  return [...new Set([...text.matchAll(MENTION_RE)].map(m => m[2]))];
}
/** A comment as plain text: `@[Ayra Khan](id)` → `@Ayra Khan`. */
export const plainMentions = (text: string) => text.replace(MENTION_RE, '@$1');
const clipText = (s: string, max: number) =>
  s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;

/**
 * Same rules as notify_task_comment in 0022_comment_mentions.sql. People @mentioned get
 * "mentioned you"; the others on the task (assignee, creator, project PM, earlier commenters)
 * get "new comment". Never the writer, and nobody twice.
 */
function notifyComment(state: CRMState, actor: Member, task: Task, message: string) {
  const text = clipText(plainMentions(message).replace(/\s+/g, ' ').trim(), 160);
  const active = (id: string | null | undefined): id is string =>
    Boolean(id) && id !== actor.id && state.members.some(m => m.id === id);
  const mentioned = mentionedIds(message).filter(active);
  for (const id of mentioned) {
    notify(
      state,
      id,
      'task_mention',
      `${actor.name} mentioned you`,
      `"${task.title}": ${text}`,
      task.id,
    );
  }
  const pmId = state.projects.find(p => p.id === task.projectId)?.pmId ?? null;
  const earlier = state.activities
    .filter(a => a.taskId === task.id && a.type === 'comment')
    .map(a => a.actorId);
  const others = new Set([task.assigneeId, task.createdBy, pmId, ...earlier]);
  for (const id of others) {
    if (!active(id) || mentioned.includes(id)) continue;
    notify(
      state,
      id,
      'task_comment',
      'New comment',
      `${actor.name} on "${task.title}": ${text}`,
      task.id,
    );
  }
}

export function addTaskActivity(
  state: CRMState,
  actorId: string,
  taskId: string,
  message: string,
  status?: TaskStatus,
): CRMState {
  const actor = who(state, actorId);
  const next = clone(state);
  const task = next.tasks.find(x => x.id === taskId);
  if (!task) throw new Error('Task not found');
  if (!status && !message.trim()) throw new Error('Add a comment');
  if (status && task.status !== status) {
    const project = next.projects.find(p => p.id === task.projectId);
    if (!canSetTaskStatus(actor.role, project?.category, status))
      throw new Error(
        "On SEO projects the work is reviewed first: submit it for review and the project's manager will approve it",
      );
    const previous = task.status;
    task.status = status;
    if (status === 'in_progress' && !task.startedAt) task.startedAt = nowIso();
    next.activities.unshift({
      id: id(),
      taskId,
      actorId,
      type: 'status_changed',
      message: `Changed status from ${TASK_STATUS_WORDS[previous]} to ${TASK_STATUS_WORDS[status]}`,
      createdAt: nowIso(),
    });
    notifyStatusChange(next, actor, task, previous);
  }
  if (message.trim()) {
    notifyComment(next, actor, task, message.trim());
    next.activities.unshift({
      id: id(),
      taskId,
      actorId,
      type: 'comment',
      message: message.trim(),
      createdAt: nowIso(),
    });
  }
  return next;
}
export const PROJECT_STATUSES: ProjectStatus[] = [
  'planning',
  'in_progress',
  'on_hold',
  'completed',
];
const isDay = (v: string | null | undefined) => v == null || /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Checks a project change against the project as it is (dates are compared after merging). */
export function validateProjectUpdate(project: Project, changes: ProjectUpdate): void {
  if (!Object.keys(changes).length) throw new Error('Nothing to update');
  if (changes.name !== undefined && !changes.name.trim())
    throw new Error('Project name is required');
  if (changes.category !== undefined && !DEPARTMENTS.includes(changes.category))
    throw new Error('Unknown department');
  if (changes.status !== undefined && !PROJECT_STATUSES.includes(changes.status))
    throw new Error('Unknown project status');
  if (changes.budgetUsd != null && (!Number.isFinite(changes.budgetUsd) || changes.budgetUsd < 0))
    throw new Error('Invalid budget');
  if (!isDay(changes.plannedStart) || !isDay(changes.dueDate)) throw new Error('Invalid date');
  const start = changes.plannedStart !== undefined ? changes.plannedStart : project.plannedStart;
  const due = changes.dueDate !== undefined ? changes.dueDate : project.dueDate;
  if (start && due && due < start) throw new Error('Due date must follow planned start');
}

export function validateTaskUpdate(task: Task, changes: TaskUpdate): void {
  if (!Object.keys(changes).length) throw new Error('Nothing to update');
  if (changes.title !== undefined && !changes.title.trim())
    throw new Error('Task title is required');
  if (changes.priority !== undefined && !PRIORITIES.includes(changes.priority))
    throw new Error('Unknown priority');
  if (!isDay(changes.plannedStart) || !isDay(changes.dueDate)) throw new Error('Invalid date');
  const start = changes.plannedStart !== undefined ? changes.plannedStart : task.plannedStart;
  const due = changes.dueDate !== undefined ? changes.dueDate : task.dueDate;
  if (start && due && start > due) throw new Error('Due date must follow start date');
  if (changes.taskType !== undefined || changes.taskSubtype !== undefined) {
    const type = changes.taskType !== undefined ? changes.taskType : task.taskType;
    const sub = changes.taskSubtype !== undefined ? changes.taskSubtype : task.taskSubtype;
    validateTaskType(type, type === 'link_building' ? sub : null);
  }
}

export function validateClientUpdate(changes: ClientUpdate): void {
  if (!Object.keys(changes).length) throw new Error('Nothing to update');
  if (changes.legalName !== undefined && !changes.legalName.trim())
    throw new Error('Client legal name is required');
}

/** Same rules as 0016_edit_records.sql (used by the demo; the database enforces them live). */
export function updateProject(
  state: CRMState,
  actorId: string,
  projectId: string,
  changes: ProjectUpdate,
): CRMState {
  const actor = who(state, actorId);
  const next = clone(state);
  const project = next.projects.find(p => p.id === projectId);
  if (!project) throw new Error('Project not found');
  validateProjectUpdate(project, changes);
  const { pmId, ...rest } = changes;
  if (pmId !== undefined && pmId !== project.pmId) {
    if (!canReassignProjectPM(actor.role))
      throw new Error("Only Admins and Senior PMs can change a project's PM");
    if (!next.members.some(m => m.id === pmId && m.role === 'pm'))
      throw new Error('Invalid project manager');
    project.pmId = pmId;
    project.assignedBy = actor.id;
    project.assignedAt = nowIso();
    for (const n of next.notices)
      if (n.targetId === project.id && n.type === 'project_unassigned' && !n.resolvedAt)
        n.resolvedAt = nowIso();
    if (pmId !== actor.id)
      notify(
        next,
        pmId,
        'project_assigned',
        'Project assigned to you',
        'You are now responsible for the project.',
        project.id,
      );
  }
  Object.assign(project, {
    ...rest,
    ...(rest.name !== undefined ? { name: rest.name.trim() } : {}),
    updatedBy: actor.id,
    updatedAt: nowIso(),
  });
  if (rest.status === 'in_progress' && !project.startedAt) project.startedAt = nowIso();
  return next;
}

/** Same rules and history lines as log_task_edit in 0016_edit_records.sql. */
export function updateTask(
  state: CRMState,
  actorId: string,
  taskId: string,
  changes: TaskUpdate,
): CRMState {
  const actor = who(state, actorId);
  const next = clone(state);
  const task = next.tasks.find(t => t.id === taskId);
  if (!task) throw new Error('Task not found');
  validateTaskUpdate(task, changes);
  const reassign = changes.assigneeId !== undefined && changes.assigneeId !== task.assigneeId;
  if (reassign && !next.members.some(m => m.id === changes.assigneeId))
    throw new Error('Unknown assignee');
  const before = { ...task };
  Object.assign(task, changes, changes.title !== undefined ? { title: changes.title.trim() } : {});
  if (task.taskType !== 'link_building' && task.taskSubtype) task.taskSubtype = null;

  const said: string[] = [];
  if (task.title !== before.title) said.push(`renamed it to "${task.title}"`);
  if (task.assigneeId !== before.assigneeId) {
    const name = next.members.find(m => m.id === task.assigneeId)?.name ?? 'someone';
    said.push(`reassigned it to ${name}`);
  }
  if (task.dueDate !== before.dueDate) said.push(`moved the due date to ${dayLabel(task.dueDate)}`);
  if (task.plannedStart !== before.plannedStart)
    said.push(`set the planned start to ${dayLabel(task.plannedStart)}`);
  if (task.priority !== before.priority)
    said.push(`set the priority to ${formatStatus(task.priority)}`);
  if (task.description !== before.description) said.push('updated the description');
  if (task.requestedBy !== before.requestedBy || task.purpose !== before.purpose)
    said.push('updated who asked for it and why');
  if (
    (task.taskType ?? null) !== (before.taskType ?? null) ||
    (task.taskSubtype ?? null) !== (before.taskSubtype ?? null)
  )
    said.push('changed the task type');
  if (!said.length) return next;

  next.activities.unshift({
    id: id(),
    taskId,
    actorId,
    type: 'edited',
    // Shown under the person's name, so it starts with the change itself.
    message: `${said.join(', ').replace(/^./, c => c.toUpperCase())}.`,
    createdAt: nowIso(),
  });
  if (task.assigneeId !== before.assigneeId) {
    if (task.assigneeId !== actorId)
      notify(next, task.assigneeId, 'task_assigned', 'New task assigned', task.title, task.id);
    if (before.assigneeId !== actorId) {
      const to = next.members.find(m => m.id === task.assigneeId)?.name ?? 'someone else';
      notify(
        next,
        before.assigneeId,
        'task_updated',
        'Task reassigned',
        `${actor.name} gave "${task.title}" to ${to}.`,
        task.id,
      );
    }
  } else if (task.dueDate !== before.dueDate && task.assigneeId !== actorId) {
    notify(
      next,
      task.assigneeId,
      'task_updated',
      'Due date changed',
      `${actor.name} moved the due date of "${task.title}" to ${dayLabel(task.dueDate)}.`,
      task.id,
    );
  }
  return next;
}

export function updateClient(
  state: CRMState,
  actorId: string,
  clientId: string,
  changes: ClientUpdate,
): CRMState {
  const actor = who(state, actorId);
  const next = clone(state);
  const client = next.clients.find(c => c.id === clientId);
  if (!client) throw new Error('Client not found');
  validateClientUpdate(changes);
  Object.assign(
    client,
    changes,
    changes.legalName !== undefined ? { legalName: changes.legalName.trim() } : {},
    { updatedBy: actor.id, updatedAt: nowIso() },
  );
  return next;
}

export function markNotificationsRead(state: CRMState, actorId: string): CRMState {
  who(state, actorId);
  const next = clone(state);
  for (const n of next.notices.filter(x => x.recipientId === actorId && !x.readAt))
    n.readAt = nowIso();
  return next;
}
export function ingestVerifiedPaidEvent(
  state: CRMState,
  event: PaidEvent,
): { state: CRMState; status: 'recorded' | 'duplicate'; payment: Payment } {
  if (!event.externalId || event.amount <= 0 || !Number.isFinite(event.amount) || !event.currency)
    throw new Error('Invalid paid event');
  const next = clone(state),
    existing = next.payments.find(x => x.externalId === event.externalId);
  if (existing) return { state: next, status: 'duplicate', payment: existing };
  if (!next.clients.some(c => c.id === event.clientId)) throw new Error('Client not found');
  if (event.projectId && !next.projects.some(p => p.id === event.projectId))
    throw new Error('Project not found');
  const payment: Payment = {
    id: id(),
    externalId: event.externalId,
    clientId: event.clientId,
    projectId: event.projectId || null,
    amount: event.amount,
    currency: event.currency,
    billing: event.billing,
    occurredAt: event.occurredAt,
  };
  next.payments.push(payment);
  for (const manager of next.members.filter(x => ['admin', 'senior_pm', 'pm'].includes(x.role)))
    notify(
      next,
      manager.id,
      'payment_received',
      'Paid order received',
      `${event.currency} ${event.amount.toFixed(2)} ${event.billing === 'recurring' ? 'renewal' : 'payment'}; ${payment.projectId ? 'linked to project' : 'project setup needed'}.`,
      payment.id,
    );
  return { state: next, status: 'recorded', payment };
}
