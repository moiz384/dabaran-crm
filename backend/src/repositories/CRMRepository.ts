import type {
  AssignPMResponse,
  AuditEntry,
  AvatarContentType,
  Client,
  ClientInput,
  ComposeInput,
  CRMState,
  InboxResponse,
  Member,
  MemberUpdate,
  Project,
  ProjectInput,
  ReplyInput,
  StaffRecord,
  Task,
  TaskInput,
  TaskStatus,
  ThreadResponse,
  Mailbox,
  ThreadAction,
  EmailAnalysis,
} from '@dabaran/shared';

export interface AttachmentSource {
  filename: string;
  mimeType: string;
  /** null in demo mode (no file content). */
  mailboxAddress: string | null;
  gmailMessageId: string | null;
  partId: string | null;
}

/**
 * Everything the API can do with CRM data, on behalf of ONE signed-in member (`actorId`).
 * A new repository is created per request by the auth middleware.
 *
 * Implementations:
 *   DemoRepository     → in-memory illustrative data (DEMO_MODE=true)
 *   SupabaseRepository → real database, protected by Row Level Security
 */
export interface CRMRepository {
  readonly actorId: string;

  /** All data the member may see. Notifications are only their own. */
  loadWorkspace(): Promise<CRMState>;

  createProject(input: ProjectInput): Promise<Project>;
  assignProjectManager(projectId: string, pmId: string): Promise<AssignPMResponse>;

  createTask(input: TaskInput): Promise<Task>;
  /** Add a comment and/or change status. */
  addTaskActivity(taskId: string, message: string, status?: TaskStatus): Promise<void>;

  createClient(input: ClientInput): Promise<Client>;

  markAllNotificationsRead(): Promise<void>;

  /** Admin only: change a staff member's role and/or department. */
  updateMember(memberId: string, changes: MemberUpdate): Promise<Member>;
  /** Admin only: everyone, including deactivated people and directory entries not signed in yet. */
  listPeople(): Promise<{ people: StaffRecord[]; lastDirectorySync: string | null }>;
  /** Throws 403 unless the member is an Admin. */
  requireAdmin(): Promise<void>;
  /** Admin only: newest sensitive changes first. */
  listAudit(): Promise<AuditEntry[]>;

  /** Shared inbox: the conversations the member may read (newest first) and the mailboxes. */
  loadInbox(): Promise<InboxResponse>;
  /** One conversation with all its messages. 404 when it doesn't exist or isn't visible. */
  loadThread(threadId: string): Promise<ThreadResponse>;
  markThreadRead(threadId: string): Promise<void>;
  /** Link to a project (its client comes along), or unlink with null. */
  linkThread(threadId: string, projectId: string | null): Promise<ThreadResponse>;
  replyToThread(threadId: string, input: ReplyInput): Promise<ThreadResponse>;
  /** Clients/projects of linked conversations the member can see from an email domain. */
  domainHints(domain: string): Promise<{ clientId: string; projectId: string | null }[]>;
  /** The newest AI analysis of a conversation the member can read, or null. */
  latestAnalysis(threadId: string): Promise<EmailAnalysis | null>;
  /** Demo mode only; live analyses are written by the server (routes/inbox.ts). */
  saveAnalysis(analysis: EmailAnalysis): Promise<void>;
  /** Demo mode only; live actions go through Gmail (routes/inbox.ts). */
  threadAction(threadId: string, action: ThreadAction): Promise<ThreadResponse>;
  /** The connected mailboxes, with what this member may do with each. */
  myMailboxes(): Promise<Mailbox[]>;
  /** Where an attachment can be fetched from, or null if missing or not readable. */
  attachmentSource(attachmentId: string): Promise<AttachmentSource | null>;
  composeEmail(input: ComposeInput): Promise<ThreadResponse>;

  /** Store the member's profile photo (already validated) and return its public URL. */
  setAvatar(image: Buffer, contentType: AvatarContentType): Promise<string>;
  /** Remove the member's profile photo. */
  removeAvatar(): Promise<void>;
}
