import type {
  AssignPMResponse,
  AuditEntry,
  AvatarContentType,
  Client,
  ClientInput,
  ClientUpdate,
  ProjectUpdate,
  TaskUpdate,
  ComposeInput,
  CRMState,
  InboxResponse,
  Member,
  MemberUpdate,
  Project,
  ProjectInput,
  ReplyInput,
  PeopleResponse,
  Task,
  TaskInput,
  TaskStatus,
  ThreadResponse,
  Mailbox,
  MailboxAccessLevel,
  MailboxAccessResponse,
  MailboxSyncStatus,
  ThreadAction,
  EmailTag,
  TagColor,
  TaskFile,
} from '@dabaran/shared';

/** A file or link to put on a task (Drive files arrive once their upload finishes). */
export interface NewTaskFile {
  kind: TaskFile['kind'];
  name: string;
  url: string;
  driveFileId?: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
}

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
  /** The task with its project and client names (for Drive folder names); 404 if unknown. */
  taskForFiles(taskId: string): Promise<{ task: Task; projectName: string; clientName: string }>;
  listTaskFiles(taskId: string): Promise<TaskFile[]>;
  addTaskFile(taskId: string, file: NewTaskFile): Promise<TaskFile>;
  /** Removes it from the task and returns it (so a Drive file can be moved to Drive's bin). */
  removeTaskFile(fileId: string): Promise<TaskFile>;

  createClient(input: ClientInput): Promise<Client>;

  /** Change a project's details/status, or hand it to another PM (`pmId`). */
  updateProject(projectId: string, changes: ProjectUpdate): Promise<Project>;
  /** Change a task's details, or give it to someone else (`assigneeId`). */
  updateTask(taskId: string, changes: TaskUpdate): Promise<Task>;
  updateClient(clientId: string, changes: ClientUpdate): Promise<Client>;

  markAllNotificationsRead(): Promise<void>;

  /** Admin only: change a staff member's role and/or department. */
  updateMember(memberId: string, changes: MemberUpdate): Promise<Member>;
  /** Admin only: everyone, including deactivated people and directory entries not signed in yet. */
  listPeople(): Promise<PeopleResponse>;
  /**
   * Admin only: `linkedEmail` becomes part of the person whose main account is `mainEmail`
   * (both must have the same Employee ID in Google). Its own profile is switched off and its
   * Gmail comes into the main account's Inbox.
   */
  linkAccounts(mainEmail: string, linkedEmail: string): Promise<void>;
  /** Admin only: undo a link; that account's mail leaves the main account's Inbox. */
  unlinkAccount(linkedEmail: string): Promise<void>;
  /** Throws 403 unless the member is an Admin. */
  requireAdmin(): Promise<void>;
  /**
   * Admin only: keep a person's Gmail out of the CRM (removing copies already imported), or
   * allow it again. By email, so it works before they've signed in.
   */
  setMailImport(email: string, on: boolean): Promise<void>;
  /** Admin only: who can read, or read and send from, a shared mailbox. */
  mailboxAccess(mailboxId: string): Promise<MailboxAccessResponse>;
  /** Admin only: give someone access to a shared mailbox, change it, or take it away. */
  setMailboxAccess(
    mailboxId: string,
    memberId: string,
    access: MailboxAccessLevel | 'none',
  ): Promise<MailboxAccessResponse>;
  /** Admin only: remove a shared address and its copies from the CRM. */
  removeSharedMailbox(mailboxId: string): Promise<void>;
  /** Demo mode only: the sample mailboxes, for Integrations (live lists them with the secret key). */
  demoMailboxes?(): Promise<MailboxSyncStatus[]>;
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
  /** Every conversation linked to a project (all staff can read these), newest first. */
  projectEmails(projectId: string): Promise<InboxResponse>;
  /** Give a conversation to a staff member (they're notified), or take it back with null. */
  assignThread(threadId: string, memberId: string | null): Promise<ThreadResponse>;
  /** Put a tag on a conversation or take it off. */
  tagThread(threadId: string, tagId: string, on: boolean): Promise<ThreadResponse>;
  /** A new company-wide tag, or the existing one with that name (already validated). */
  createTag(name: string, color: TagColor): Promise<EmailTag>;
  /** Only whoever made the tag, or an Admin. */
  deleteTag(tagId: string): Promise<void>;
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
  /** Turn the member's own notification emails on or off. */
  setEmailAlerts(on: boolean): Promise<void>;
}
