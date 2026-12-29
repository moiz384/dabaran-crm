/**
 * HTTP contract between frontend and backend.
 *
 * Every endpoint lives under /api and speaks JSON. Errors always look like `{ "error": "message" }`.
 *
 * | Method | Path                                   | Body                 | Response               |
 * | ------ | -------------------------------------- | -------------------- | ---------------------- |
 * | GET    | /api/health                            | –                    | HealthResponse         |
 * | GET    | /api/workspace                         | –                    | WorkspaceResponse      |
 * | POST   | /api/projects                          | ProjectInput         | CreateProjectResponse  |
 * | POST   | /api/projects/:projectId/assign-pm     | AssignPMRequest      | AssignPMResponse       |
 * | PATCH  | /api/projects/:projectId               | ProjectUpdate        | CreateProjectResponse  |
 * | PATCH  | /api/tasks/:taskId                     | TaskUpdate           | CreateTaskResponse     |
 * | PATCH  | /api/clients/:clientId                 | ClientUpdate         | CreateClientResponse   |
 * | POST   | /api/tasks                             | TaskInput            | CreateTaskResponse     |
 * | POST   | /api/tasks/:taskId/activity            | TaskActivityRequest  | OkResponse             |
 * | GET    | /api/tasks/:taskId/files               | –                    | TaskFilesResponse      |
 * | POST   | /api/tasks/:taskId/files/links         | AddTaskLinkRequest   | TaskFileResponse       |
 * | POST   | /api/tasks/:taskId/files/uploads       | StartUploadRequest   | StartUploadResponse    |
 * | PUT    | /api/file-uploads/:uploadId?offset=N   | file bytes (**)      | UploadChunkResponse    |
 * | DELETE | /api/file-uploads/:uploadId            | –                    | OkResponse             |
 * | POST   | /api/tasks/:taskId/files/attach        | AttachUploadsRequest | TaskFilesResponse      |
 * | DELETE | /api/task-files/:fileId                | –                    | OkResponse             |
 * | POST   | /api/clients                           | ClientInput          | CreateClientResponse   |
 * | POST   | /api/notifications/read-all            | –                    | OkResponse             |
 * | PATCH  | /api/members/:memberId     (Admin)     | MemberUpdate         | UpdateMemberResponse   |
 * | GET    | /api/admin/people          (Admin)     | –                    | PeopleResponse         |
 * | PUT    | /api/admin/mail-import     (Admin)     | MailImportRequest    | OkResponse             |
 * | POST   | /api/admin/account-links   (Admin)     | AccountLinkRequest   | OkResponse             |
 * | DELETE | /api/admin/account-links/:email (Admin) | –                   | OkResponse             |
 * | POST   | /api/session/linked-account            | –                    | LinkedSessionResponse  |
 * | GET    | /api/admin/audit           (Admin)     | –                    | AuditResponse          |
 * | GET    | /api/admin/google/status   (Admin)     | –                    | GoogleStatusResponse   |
 * | POST   | /api/admin/google/directory-sync (Admin) | DirectorySyncRequest | DirectorySyncResponse |
 * | GET    | /api/cron/directory-sync   (Vercel cron) | –                  | DirectorySyncResponse  |
 * | GET    | /api/admin/mailboxes       (Admin)     | –                    | MailboxesResponse      |
 * | POST   | /api/admin/mailboxes       (Admin)     | AddMailboxRequest    | MailboxesResponse      |
 * | POST   | /api/admin/mailboxes/sync  (Admin)     | –                    | MailboxesResponse      |
 * | GET    | /api/admin/mailboxes/:id/access (Admin) | –                   | MailboxAccessResponse  |
 * | PUT    | /api/admin/mailboxes/:id/access (Admin) | MailboxAccessRequest | MailboxAccessResponse |
 * | DELETE | /api/admin/mailboxes/:id   (Admin)     | –                    | OkResponse             |
 * | GET    | /api/cron/mail-sync        (Vercel cron) | –                  | MailboxesResponse      |
 * | GET    | /api/inbox                             | –                    | InboxResponse          |
 * | POST   | /api/inbox/refresh                     | –                    | RefreshInboxResponse   |
 * | GET    | /api/inbox/threads/:threadId           | –                    | ThreadResponse         |
 * | POST   | /api/inbox/threads/:threadId/read      | –                    | OkResponse             |
 * | POST   | /api/inbox/threads/:threadId/link      | LinkThreadRequest    | ThreadResponse         |
 * | POST   | /api/inbox/threads/:threadId/action    | ThreadActionRequest  | ThreadResponse         |
 * | POST   | /api/inbox/threads/:threadId/assign    | AssignThreadRequest  | ThreadResponse         |
 * | POST   | /api/inbox/threads/:threadId/tags      | ThreadTagRequest     | ThreadResponse         |
 * | POST   | /api/inbox/tags                        | CreateTagRequest     | CreateTagResponse      |
 * | DELETE | /api/inbox/tags/:tagId                 | –                    | OkResponse             |
 * | GET    | /api/projects/:projectId/emails        | –                    | InboxResponse          |
 * | POST   | /api/inbox/threads/:threadId/reply     | ReplyInput           | ThreadResponse         |
 * | POST   | /api/inbox/compose                     | ComposeInput         | ThreadResponse         |
 * | PUT    | /api/me/avatar                         | image bytes (*)      | AvatarResponse         |
 * | DELETE | /api/me/avatar                         | –                    | AvatarResponse         |
 * | PUT    | /api/me/email-alerts                   | EmailAlertsRequest   | EmailAlertsRequest     |
 * | GET    | /api/cron/notification-emails (Vercel cron) | –               | –                      |
 * | GET    | /api/cron/due-reminders    (Vercel cron) | –                  | –                      |
 * | POST   | /api/demo/reset            (demo only) | –                    | OkResponse             |
 * | POST   | /api/payment-portal/webhook            | portal event         | 501 until verified     |
 *
 * (*) Raw image body, not JSON: `Content-Type` is one of AVATAR_CONTENT_TYPES, at most
 *     AVATAR_MAX_BYTES. The frontend crops/shrinks photos to 256×256 before uploading.
 * (**) Raw bytes of the file from `offset`, in pieces of UPLOAD_CHUNK_BYTES (the last may be
 *     shorter). The server passes them on to Google Drive.
 *
 * Authentication:
 *   live mode → `Authorization: Bearer <Supabase access token>`
 *   demo mode → `X-Demo-User: <member id>` (ignored outside demo mode)
 */
import type {
  AccountLinkSuggestion,
  AuditEntry,
  DirectorySyncReport,
  Client,
  CRMState,
  Member,
  Project,
  StaffRecord,
  Task,
  TaskStatus,
} from './domain';
import type {
  EmailMessage,
  EmailTag,
  Mailbox,
  TagColor,
  ThreadAction,
  ThreadSummary,
} from './mail';

export const DEMO_USER_HEADER = 'X-Demo-User';

export type ApiMode = 'demo' | 'live';

export interface HealthResponse {
  ok: true;
  mode: ApiMode;
}

/** Everything the signed-in member can see. Notifications are only the member's own. */
export interface WorkspaceResponse {
  actorId: string;
  state: CRMState;
}

export interface CreateProjectResponse {
  project: Project;
}

export interface CreateTaskResponse {
  task: Task;
}

export interface CreateClientResponse {
  client: Client;
}

/** Everyone the Admin manages: CRM profiles plus Google directory entries not signed in yet. */
export interface PeopleResponse {
  /** Everyone, except accounts linked to another (they show on their main account's row). */
  people: StaffRecord[];
  /** When the Google directory was last synced; null = never. */
  lastDirectorySync: string | null;
  /** Accounts that look like the same person and aren't linked yet. */
  linkSuggestions: AccountLinkSuggestion[];
}

/** Admin: make `linkedEmail` part of the person whose main account is `mainEmail`. */
export interface AccountLinkRequest {
  mainEmail: string;
  linkedEmail: string;
}

/**
 * After signing in with a linked account: a one-time token that signs the browser in as the
 * main account instead (`supabase.auth.verifyOtp({ type: 'magiclink', token_hash })`).
 * `switchTo` is null when the account isn't linked to another.
 */
export interface LinkedSessionResponse {
  switchTo: { mainEmail: string; tokenHash: string } | null;
}

/** apply: false → preview the changes only. */
export interface DirectorySyncRequest {
  apply: boolean;
}

export interface DirectorySyncResponse {
  reports: DirectorySyncReport[];
}

/** Newest first. */
export interface AuditResponse {
  entries: AuditEntry[];
}

/** A connected Gmail mailbox and how far its sync has got (Integrations page). */
export interface MailboxSyncStatus {
  id: string;
  address: string;
  displayName: string;
  kind: 'personal' | 'shared';
  /**
   * waiting     not imported yet
   * importing   first import under way
   * up_to_date  imported; new mail arrives at each sync
   * error       the last sync failed (see `error`)
   * disconnected  the person left every CRM group
   */
  status: 'waiting' | 'importing' | 'up_to_date' | 'error' | 'disconnected';
  importedThreads: number;
  /** Shared mailboxes: how many people have access to it (personal ones: 0, they're the owner's). */
  accessCount: number;
  lastSyncedAt: string | null;
  error: string | null;
}

export interface MailboxesResponse {
  mailboxes: MailboxSyncStatus[];
  /** Some mailboxes still have work left (call sync again). */
  remaining: boolean;
}

/** What someone may do with a shared mailbox: read it, or read and send from it. */
export type MailboxAccessLevel = 'read' | 'send';
export const MAILBOX_ACCESS_LABEL: Record<MailboxAccessLevel, string> = {
  read: 'Can read',
  send: 'Can read and send',
};

/** Who can use one shared mailbox (Admin, Integrations → Gmail mailboxes → Manage). */
export interface MailboxAccessResponse {
  mailboxId: string;
  address: string;
  displayName: string;
  people: { memberId: string; name: string; email: string | null; access: MailboxAccessLevel }[];
}

/** Give someone access to a shared mailbox, change it, or take it away ('none'). */
export interface MailboxAccessRequest {
  memberId: string;
  access: MailboxAccessLevel | 'none';
}

/** A shared address such as projects@dabaran.com (must be a user account in Google). */
export interface AddMailboxRequest {
  address: string;
  displayName: string;
}

export interface RefreshInboxResponse {
  /** More to do: call again (the first import of a mailbox takes several rounds). */
  remaining: boolean;
  /** The caller's mailbox is still in its first import. */
  importing: boolean;
  /** Conversations imported so far, while importing. */
  importedThreads: number;
}

/** One step of the Google Workspace connection test (Integrations page). */
export interface GoogleCheck {
  label: string;
  ok: boolean;
  detail: string;
}

export interface GoogleStatusResponse {
  checks: GoogleCheck[];
}

/** The conversations the member may read (newest first) and the mailboxes they come from. */
export interface InboxResponse {
  mailboxes: Mailbox[];
  threads: ThreadSummary[];
  /** False until the Gmail connection is set up: reading works, sending is switched off. */
  sendingEnabled: boolean;
  /** Every tag, A–Z (shared by the whole company). */
  tags: EmailTag[];
}

/** One conversation with every message, oldest first. */
export interface ThreadResponse {
  thread: ThreadSummary;
  messages: EmailMessage[];
}

export interface ThreadActionRequest {
  action: ThreadAction;
}

/** null unlinks the conversation. */
export interface LinkThreadRequest {
  projectId: string | null;
}

/** null takes the conversation back from whoever has it. */
export interface AssignThreadRequest {
  memberId: string | null;
}

/** Put a tag on a conversation (on: true) or take it off. */
export interface ThreadTagRequest {
  tagId: string;
  on: boolean;
}

export interface CreateTagRequest {
  name: string;
  color: TagColor;
}

/** The new tag, or the existing one with the same name. */
export interface CreateTagResponse {
  tag: EmailTag;
}

export interface UpdateMemberResponse {
  member: Member;
}

export interface TaskActivityRequest {
  /** Comment text; may be empty when only the status changes. */
  message: string;
  status?: TaskStatus;
}

export interface AssignPMRequest {
  pmId: string;
}

/**
 * `assigned`          → this request set the PM.
 * `already_assigned`  → another Senior PM got there first; names say who assigned whom.
 */
export interface AssignPMResponse {
  status: 'assigned' | 'already_assigned';
  assignedByName: string | null;
  assignedToName: string | null;
}

export interface OkResponse {
  ok: true;
}

/** Profile photo upload limits (also enforced by the storage bucket in Supabase). */
export const AVATAR_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AvatarContentType = (typeof AVATAR_CONTENT_TYPES)[number];
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

/** The caller's profile photo after an upload or removal (null = initials). */
/** Admin: allow (on) or keep out (off) a person's Gmail, by their email address. */
export interface MailImportRequest {
  email: string;
  on: boolean;
}

/** Your own on/off switch for notification emails. */
export interface EmailAlertsRequest {
  emailAlerts: boolean;
}

export interface AvatarResponse {
  avatarUrl: string | null;
}

export interface ErrorResponse {
  error: string;
}

// ─── Files on tasks (company shared drive) ──────────────────────────────────

/** The company shared drive the CRM keeps task files in. */
export const SHARED_DRIVE_NAME = 'Dabaran CRM';
/** Upload pieces: under Vercel's 4.5 MB request limit, and a multiple of 256 KB (Google). */
export const UPLOAD_CHUNK_BYTES = 3 * 1024 * 1024;
/** Largest file the CRM accepts. */
export const UPLOAD_MAX_BYTES = 500 * 1024 * 1024;

/** A file in the shared drive, or a plain link, on a task. */
export interface TaskFile {
  id: string;
  taskId: string;
  kind: 'drive' | 'link';
  name: string;
  /** Opens the file in Google Drive (or the link). */
  url: string;
  driveFileId: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  addedBy: string;
  createdAt: string;
}
export interface TaskFilesResponse {
  files: TaskFile[];
}
export interface TaskFileResponse {
  file: TaskFile;
}
export interface AddTaskLinkRequest {
  url: string;
  /** Shown instead of the address; optional. */
  name?: string;
}
export interface StartUploadRequest {
  name: string;
  sizeBytes: number;
  mimeType: string;
}
export interface StartUploadResponse {
  uploadId: string;
}
/** A file that's in the task's Drive folder but not on the task yet. */
export interface UploadedFile {
  uploadId: string;
  name: string;
  /** Opens it in Google Drive. */
  url: string;
  mimeType: string;
  sizeBytes: number;
}
/** `received` bytes so far; `uploaded` once the whole file is in Drive. */
export interface UploadChunkResponse {
  received: number;
  uploaded?: UploadedFile;
}
/** Finished uploads to put on the task ("Add these files to the task"). */
export interface AttachUploadsRequest {
  uploadIds: string[];
}
