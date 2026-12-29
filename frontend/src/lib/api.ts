/**
 * Typed HTTP client for the backend API (contract: shared/src/api.ts).
 *
 * The browser always calls relative `/api/...` URLs; next.config.ts forwards them to the
 * backend server (API_URL). The frontend never talks to the database directly.
 */
import {
  DEMO_USER_HEADER,
  type AssignPMResponse,
  type AuditResponse,
  type MailboxAccessLevel,
  type MailboxAccessResponse,
  type AvatarResponse,
  type ClientInput,
  type ClientUpdate,
  type ComposeInput,
  type CreateClientResponse,
  type CreateProjectResponse,
  type CreateTagResponse,
  type CreateTaskResponse,
  type DirectorySyncResponse,
  type EmailAlertsRequest,
  type ErrorResponse,
  type GoogleStatusResponse,
  type InboxResponse,
  type MailboxesResponse,
  type RefreshInboxResponse,
  type MemberUpdate,
  type OkResponse,
  type PeopleResponse,
  type ProjectInput,
  type ProjectUpdate,
  type ReplyInput,
  type TaskActivityRequest,
  type StartUploadRequest,
  type StartUploadResponse,
  type TaskFileResponse,
  type TaskFilesResponse,
  type UploadChunkResponse,
  type TagColor,
  type TaskInput,
  type TaskUpdate,
  type ThreadAction,
  type ThreadResponse,
  type UpdateMemberResponse,
  type WorkspaceResponse,
} from '@dabaran/shared';
import { DEMO_MODE } from './config';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Who is calling: the demo persona id, or the signed-in Supabase session token. */
async function authHeaders(demoPersona: string): Promise<Record<string, string>> {
  if (DEMO_MODE) return { [DEMO_USER_HEADER]: demoPersona };
  const { createClient } = await import('./supabase/client');
  const { data } = await createClient().auth.getSession();
  return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {};
}

/**
 * @param getDemoPersona returns the member id to act as in demo mode (ignored in live mode).
 */
export function createApiClient(getDemoPersona: () => string) {
  /** JSON by default; a Blob body (e.g. an image) is sent as-is with its own type. */
  async function request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<T> {
    const isBlob = body instanceof Blob;
    let res: Response;
    try {
      res = await fetch(`/api${path}`, {
        method,
        headers: {
          'Content-Type': isBlob ? body.type : 'application/json',
          ...(await authHeaders(getDemoPersona())),
        },
        body: body === undefined ? undefined : isBlob ? body : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, 'Cannot reach the API server. Check your connection.');
    }

    const data = (await res.json().catch(() => null)) as T | ErrorResponse | null;
    if (!res.ok) {
      const message =
        data && typeof data === 'object' && 'error' in data
          ? data.error
          : `API server unavailable (HTTP ${res.status}). Is the backend running?`;
      throw new ApiError(res.status, message);
    }
    return data as T;
  }

  return {
    getWorkspace: () => request<WorkspaceResponse>('GET', '/workspace'),

    createProject: (input: ProjectInput) =>
      request<CreateProjectResponse>('POST', '/projects', input),

    assignProjectManager: (projectId: string, pmId: string) =>
      request<AssignPMResponse>('POST', `/projects/${encodeURIComponent(projectId)}/assign-pm`, {
        pmId,
      }),

    createTask: (input: TaskInput) => request<CreateTaskResponse>('POST', '/tasks', input),

    addTaskActivity: (taskId: string, activity: TaskActivityRequest) =>
      request<OkResponse>('POST', `/tasks/${encodeURIComponent(taskId)}/activity`, activity),

    createClient: (input: ClientInput) => request<CreateClientResponse>('POST', '/clients', input),

    /** Files and links on a task (files live in the company shared drive). */
    listTaskFiles: (taskId: string) =>
      request<TaskFilesResponse>('GET', `/tasks/${encodeURIComponent(taskId)}/files`),
    addTaskLink: (taskId: string, url: string, name: string) =>
      request<TaskFileResponse>('POST', `/tasks/${encodeURIComponent(taskId)}/files/links`, {
        url,
        name,
      }),
    startUpload: (taskId: string, file: StartUploadRequest) =>
      request<StartUploadResponse>(
        'POST',
        `/tasks/${encodeURIComponent(taskId)}/files/uploads`,
        file,
      ),
    /** One piece of the file, from `offset` (raw bytes). */
    uploadPiece: (uploadId: string, offset: number, piece: Blob) =>
      request<UploadChunkResponse>(
        'PUT',
        `/file-uploads/${encodeURIComponent(uploadId)}?offset=${offset}`,
        piece,
      ),
    /** Discard an upload (a finished one goes to the shared drive's bin). */
    discardUpload: (uploadId: string) =>
      request<OkResponse>('DELETE', `/file-uploads/${encodeURIComponent(uploadId)}`),
    /** Put finished uploads on the task. */
    attachUploads: (taskId: string, uploadIds: string[]) =>
      request<TaskFilesResponse>('POST', `/tasks/${encodeURIComponent(taskId)}/files/attach`, {
        uploadIds,
      }),
    removeTaskFile: (fileId: string) =>
      request<OkResponse>('DELETE', `/task-files/${encodeURIComponent(fileId)}`),

    /** Send only what changes. */
    updateProject: (projectId: string, changes: ProjectUpdate) =>
      request<CreateProjectResponse>(
        'PATCH',
        `/projects/${encodeURIComponent(projectId)}`,
        changes,
      ),
    updateTask: (taskId: string, changes: TaskUpdate) =>
      request<CreateTaskResponse>('PATCH', `/tasks/${encodeURIComponent(taskId)}`, changes),
    updateClient: (clientId: string, changes: ClientUpdate) =>
      request<CreateClientResponse>('PATCH', `/clients/${encodeURIComponent(clientId)}`, changes),

    markAllNotificationsRead: () => request<OkResponse>('POST', '/notifications/read-all'),

    /** Admin only: change a staff member's role and/or department. */
    updateMember: (memberId: string, changes: MemberUpdate) =>
      request<UpdateMemberResponse>('PATCH', `/members/${encodeURIComponent(memberId)}`, changes),

    /** `photo` must be a JPEG, PNG or WebP blob (see prepareAvatar). */
    uploadAvatar: (photo: Blob) => request<AvatarResponse>('PUT', '/me/avatar', photo),

    removeAvatar: () => request<AvatarResponse>('DELETE', '/me/avatar'),

    /** Your own notification emails on or off. */
    setEmailAlerts: (emailAlerts: boolean) =>
      request<EmailAlertsRequest>('PUT', '/me/email-alerts', { emailAlerts }),

    /** Admin only: everyone, including deactivated and not-yet-signed-in people. */
    listPeople: () => request<PeopleResponse>('GET', '/admin/people'),

    /** Admin: keep a person's Gmail out of the CRM (on: false), or allow it again. */
    setMailImport: (email: string, on: boolean) =>
      request<OkResponse>('PUT', '/admin/mail-import', { email, on }),

    /** Admin: one person's two Google accounts (same Employee ID); undo with unlinkAccount. */
    linkAccounts: (mainEmail: string, linkedEmail: string) =>
      request<OkResponse>('POST', '/admin/account-links', { mainEmail, linkedEmail }),
    unlinkAccount: (linkedEmail: string) =>
      request<OkResponse>('DELETE', `/admin/account-links/${encodeURIComponent(linkedEmail)}`),

    /** Admin only: the newest sensitive changes first. */
    listAudit: () => request<AuditResponse>('GET', '/admin/audit'),

    /** Admin only: try each step of the Google Workspace connection. */
    googleStatus: () => request<GoogleStatusResponse>('GET', '/admin/google/status'),

    /** Admin only: preview (apply: false) or apply the Google directory sync. */
    directorySync: (apply: boolean) =>
      request<DirectorySyncResponse>('POST', '/admin/google/directory-sync', { apply }),

    /** Admin only: Gmail mailboxes and how far their sync has got. */
    listMailboxes: () => request<MailboxesResponse>('GET', '/admin/mailboxes'),

    /** Admin only: connect CRM-group mailboxes and import/sync for up to ~30 seconds. */
    syncMailboxes: () => request<MailboxesResponse>('POST', '/admin/mailboxes/sync'),

    /** Admin only: add a shared address such as projects@dabaran.com. */
    /** Admin: who can use a shared mailbox, and changing it ('none' takes access away). */
    mailboxAccess: (mailboxId: string) =>
      request<MailboxAccessResponse>(
        'GET',
        `/admin/mailboxes/${encodeURIComponent(mailboxId)}/access`,
      ),
    setMailboxAccess: (mailboxId: string, memberId: string, access: MailboxAccessLevel | 'none') =>
      request<MailboxAccessResponse>(
        'PUT',
        `/admin/mailboxes/${encodeURIComponent(mailboxId)}/access`,
        { memberId, access },
      ),
    removeMailbox: (mailboxId: string) =>
      request<OkResponse>('DELETE', `/admin/mailboxes/${encodeURIComponent(mailboxId)}`),
    addMailbox: (address: string, displayName: string) =>
      request<MailboxesResponse>('POST', '/admin/mailboxes', { address, displayName }),

    /** A quick sync of the caller's mailboxes when they open the Inbox. */
    refreshInbox: () => request<RefreshInboxResponse>('POST', '/inbox/refresh'),

    /** Shared inbox: conversations the member may read, and the connected mailboxes. */
    getInbox: () => request<InboxResponse>('GET', '/inbox'),

    getThread: (threadId: string) =>
      request<ThreadResponse>('GET', `/inbox/threads/${encodeURIComponent(threadId)}`),

    markThreadRead: (threadId: string) =>
      request<OkResponse>('POST', `/inbox/threads/${encodeURIComponent(threadId)}/read`),

    /** null unlinks. */
    linkThread: (threadId: string, projectId: string | null) =>
      request<ThreadResponse>('POST', `/inbox/threads/${encodeURIComponent(threadId)}/link`, {
        projectId,
      }),

    /** Archive, delete, spam, star, mark unread… (applied in Gmail too). */
    threadAction: (threadId: string, action: ThreadAction) =>
      request<ThreadResponse>('POST', `/inbox/threads/${encodeURIComponent(threadId)}/action`, {
        action,
      }),

    replyToThread: (threadId: string, input: ReplyInput) =>
      request<ThreadResponse>(
        'POST',
        `/inbox/threads/${encodeURIComponent(threadId)}/reply`,
        input,
      ),

    composeEmail: (input: ComposeInput) => request<ThreadResponse>('POST', '/inbox/compose', input),

    /** Every conversation linked to a project. */
    getProjectEmails: (projectId: string) =>
      request<InboxResponse>('GET', `/projects/${encodeURIComponent(projectId)}/emails`),

    /** null takes it back. */
    assignThread: (threadId: string, memberId: string | null) =>
      request<ThreadResponse>('POST', `/inbox/threads/${encodeURIComponent(threadId)}/assign`, {
        memberId,
      }),

    tagThread: (threadId: string, tagId: string, on: boolean) =>
      request<ThreadResponse>('POST', `/inbox/threads/${encodeURIComponent(threadId)}/tags`, {
        tagId,
        on,
      }),

    createTag: (name: string, color: TagColor) =>
      request<CreateTagResponse>('POST', '/inbox/tags', { name, color }),

    deleteTag: (tagId: string) =>
      request<OkResponse>('DELETE', `/inbox/tags/${encodeURIComponent(tagId)}`),

    /** An attachment's file (fetched from Gmail by the API). */
    downloadAttachment: async (attachmentId: string): Promise<Blob> => {
      let res: Response;
      try {
        res = await fetch(`/api/inbox/attachments/${encodeURIComponent(attachmentId)}`, {
          headers: await authHeaders(getDemoPersona()),
        });
      } catch {
        throw new ApiError(0, 'Cannot reach the API server. Check your connection.');
      }
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as ErrorResponse | null;
        throw new ApiError(res.status, data?.error ?? `Download failed (HTTP ${res.status})`);
      }
      return res.blob();
    },

    resetDemo: () => request<OkResponse>('POST', '/demo/reset'),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
