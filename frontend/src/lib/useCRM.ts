'use client';
/**
 * The app's data hook. Loads the workspace from the backend API and exposes one action per
 * thing the user can do. After every successful action the workspace is re-fetched, so the
 * screen always shows what the server stored, and while the tab is visible it is re-fetched
 * every 30 s too, so other people's changes and new notifications appear without reloading.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  UPLOAD_CHUNK_BYTES,
  UPLOAD_MAX_BYTES,
  findSimilarProjects,
  findSimilarTasks,
  type AssignPMResponse,
  type ComposeInput,
  type CRMState,
  type MailboxAccessLevel,
  type MemberUpdate,
  type ProjectInput,
  type ReplyInput,
  type TaskInput,
  type TaskStatus,
  type TagColor,
  type ThreadAction,
  THREAD_ACTION_DONE,
  type ProjectUpdate,
  type TaskUpdate,
  type ClientUpdate,
} from '@dabaran/shared';
import { ApiError, createApiClient } from './api';
import { DEMO_MODE } from './config';
import { createClient } from './supabase/client';

/** Demo persona is remembered per browser (a convenience only — data lives on the server). */
const PERSONA_KEY = 'dabaran-crm-demo-persona';
const DEFAULT_PERSONA = 'senior-1';

const EMPTY: CRMState = {
  members: [],
  clients: [],
  projects: [],
  tasks: [],
  activities: [],
  notices: [],
  payments: [],
};

function readStoredPersona(): string {
  try {
    return localStorage.getItem(PERSONA_KEY) || DEFAULT_PERSONA;
  } catch {
    return DEFAULT_PERSONA;
  }
}

function storePersona(id: string) {
  try {
    localStorage.setItem(PERSONA_KEY, id);
  } catch {
    // Storage unavailable (private mode) — persona just won't be remembered.
  }
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Action failed');

/** How often an open, visible CRM reloads the workspace (other people's changes, new alerts). */
const AUTO_REFRESH_MS = 30_000;
/** Coming back to the tab reloads it if the data is older than this. */
const STALE_AFTER_MS = 10_000;

/** Expired session, or an account without CRM access: back to sign-in with the reason. */
async function backToSignIn(status: number) {
  await createClient()
    .auth.signOut()
    .catch(() => undefined);
  location.assign(status === 403 ? '/login?error=no_access' : '/login');
}

const isSignedOut = (e: unknown) =>
  !DEMO_MODE && e instanceof ApiError && (e.status === 401 || e.status === 403);

function assignMessage(result: AssignPMResponse): string {
  return result.status === 'assigned'
    ? 'Project Manager assigned. All Senior PM alerts resolved.'
    : `Already assigned by ${result.assignedByName || 'another manager'} to ${result.assignedToName || 'a PM'}.`;
}

export function useCRM() {
  const [state, setState] = useState<CRMState>(EMPTY);
  const [actorId, setActorIdState] = useState(DEFAULT_PERSONA);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // The API client reads the current persona through a ref so it never goes stale.
  const personaRef = useRef(DEFAULT_PERSONA);
  const api = useMemo(() => createApiClient(() => personaRef.current), []);

  // Loads can overlap (a background reload while an action reloads too): only the newest one
  // is applied, and an unchanged workspace isn't applied at all, so nothing on screen flickers.
  const loadSeq = useRef(0);
  const loadedAt = useRef(0);
  const loadedJson = useRef('');

  const refresh = useCallback(async () => {
    const seq = ++loadSeq.current;
    const workspace = await api.getWorkspace();
    if (seq !== loadSeq.current) return;
    loadedAt.current = Date.now();
    const json = JSON.stringify(workspace);
    if (json === loadedJson.current) return;
    loadedJson.current = json;
    setState(workspace.state);
    setActorIdState(workspace.actorId);
  }, [api]);

  // Initial load.
  useEffect(() => {
    async function load() {
      if (DEMO_MODE) personaRef.current = readStoredPersona();
      try {
        await refresh();
      } catch (e) {
        // A remembered demo persona that no longer exists → fall back to the default once.
        if (DEMO_MODE && e instanceof ApiError && e.status === 401) {
          personaRef.current = DEFAULT_PERSONA;
          storePersona(DEFAULT_PERSONA);
          await refresh().catch(err => setError(errorText(err)));
        } else if (isSignedOut(e)) {
          await backToSignIn((e as ApiError).status);
          return;
        } else {
          setError(errorText(e));
        }
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [refresh]);

  // Auto-refresh: while the tab is visible, reload every 30 s, and straight away when someone
  // comes back to the tab or the connection returns. Quiet: a failed reload just waits for the
  // next one. Two refusals in a row mean the session really ended (one can be a token renewal).
  useEffect(() => {
    if (loading) return;
    let busy = false;
    let refusals = 0;
    async function reload(olderThan: number) {
      if (busy || document.visibilityState !== 'visible') return;
      if (Date.now() - loadedAt.current < olderThan) return;
      busy = true;
      try {
        await refresh();
        refusals = 0;
      } catch (e) {
        if (isSignedOut(e) && ++refusals >= 2) await backToSignIn((e as ApiError).status);
      } finally {
        busy = false;
      }
    }
    const timer = setInterval(() => void reload(AUTO_REFRESH_MS - 1_000), 5_000);
    const wake = () => void reload(STALE_AFTER_MS);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    window.addEventListener('online', wake);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
      window.removeEventListener('online', wake);
    };
  }, [loading, refresh]);

  /**
   * Run an API call, then re-fetch the workspace.
   * Returns the call's result, or undefined if it failed (the error is shown in a banner).
   */
  async function run<T>(
    call: () => Promise<T>,
    success?: string | ((result: T) => string),
  ): Promise<T | undefined> {
    setError('');
    setMessage('');
    try {
      const result = await call();
      await refresh();
      if (success) setMessage(typeof success === 'function' ? success(result) : success);
      return result;
    } catch (e) {
      setError(errorText(e));
      return undefined;
    }
  }

  /**
   * Run an API call that doesn't change the workspace (the inbox loads its own data).
   * Returns the result, or null if it failed (the error is shown in a banner).
   */
  async function act<T>(call: () => Promise<T>, success?: string): Promise<T | null> {
    setError('');
    if (success) setMessage('');
    try {
      const result = await call();
      if (success) setMessage(success);
      return result;
    } catch (e) {
      setError(errorText(e));
      return null;
    }
  }

  return {
    state,
    actorId,
    loading,
    error,
    setError,
    message,
    setMessage,

    /** Demo only: act as another member. */
    setActorId: (id: string) => {
      personaRef.current = id;
      storePersona(id);
      setActorIdState(id);
      void run(async () => undefined);
    },

    createProjectAction: (input: ProjectInput) =>
      run(async () => (await api.createProject(input)).project, 'Project created successfully'),

    createTaskAction: (input: TaskInput) =>
      run(async () => (await api.createTask(input)).task, 'Task created successfully'),

    assignPMAction: (projectId: string, pmId: string) =>
      run(() => api.assignProjectManager(projectId, pmId), assignMessage),

    updateTaskAction: (taskId: string, comment: string, status?: TaskStatus) =>
      run(() => api.addTaskActivity(taskId, { message: comment, status }), 'Task activity saved'),

    editProjectAction: (projectId: string, changes: ProjectUpdate) =>
      run(async () => (await api.updateProject(projectId, changes)).project, 'Project updated'),
    editTaskAction: (taskId: string, changes: TaskUpdate) =>
      run(async () => (await api.updateTask(taskId, changes)).task, 'Task updated'),
    editClientAction: (clientId: string, changes: ClientUpdate) =>
      run(async () => (await api.updateClient(clientId, changes)).client, 'Client updated'),

    markReadAction: () => run(() => api.markAllNotificationsRead()),

    /** Admin only: keep someone's Gmail out of the CRM, or allow it again. */
    setMailImportAction: (email: string, on: boolean, name: string) =>
      act(
        () => api.setMailImport(email, on),
        on ? `${name}'s Gmail can be imported again` : `${name}'s Gmail is kept out of the CRM`,
      ),

    /** Admin only: link a person's other Google accounts to their main one, or undo it. */
    linkAccountsAction: async (mainEmail: string, linkedEmails: string[]) => {
      const done = await run(async () => {
        for (const linked of linkedEmails) await api.linkAccounts(mainEmail, linked);
        return true;
      }, 'Accounts linked: one person, both mailboxes in their Inbox');
      return done === true;
    },
    unlinkAccountAction: async (linkedEmail: string) =>
      (await run(() => api.unlinkAccount(linkedEmail), `${linkedEmail} unlinked`)) !== undefined,

    updateMemberAction: (memberId: string, changes: MemberUpdate) =>
      run(async () => (await api.updateMember(memberId, changes)).member, 'Staff details saved'),

    uploadAvatarAction: (photo: Blob) =>
      run(() => api.uploadAvatar(photo), 'Profile photo updated'),

    removeAvatarAction: () => run(() => api.removeAvatar(), 'Profile photo removed'),

    setEmailAlertsAction: (on: boolean) =>
      run(() => api.setEmailAlerts(on), on ? 'Email alerts turned on' : 'Email alerts turned off'),

    addClientAction: (legalName: string, brandName: string, summary: string) =>
      run(
        async () => (await api.createClient({ legalName, brandName, summary })).client,
        'Client added',
      ),

    /** Admin pages load their own data; errors go to the banner. Nothing is cached. */
    loadPeople: () =>
      api.listPeople().then(
        r => r,
        e => {
          setError(errorText(e));
          return null;
        },
      ),
    loadAudit: () =>
      api.listAudit().then(
        r => r.entries,
        e => {
          setError(errorText(e));
          return null;
        },
      ),

    /** Admin only: test the Google Workspace connection (Integrations page). */
    testGoogle: () => act(() => api.googleStatus()),

    /** Admin only: preview, or apply, the Google Workspace directory sync. */
    syncDirectory: (apply: boolean) =>
      act(() => api.directorySync(apply), apply ? 'Staff synced from Google Workspace' : undefined),

    /** Admin only: Gmail mailboxes (Integrations page). */
    /**
     * Files and links on tasks. Files are uploaded into the task's shared-drive folder in 3 MB
     * pieces, then added to the task.
     */
    taskFiles: {
      /** Quiet: the list reloads in the background. */
      list: (taskId: string) =>
        api
          .listTaskFiles(taskId)
          .then(r => r.files)
          .catch(() => null),
      addLink: (taskId: string, url: string, name: string) =>
        run(async () => (await api.addTaskLink(taskId, url, name)).file, 'Link added'),
      /**
       * Uploads one file into the task's Drive folder (not on the task yet). Throws on failure,
       * so the upload window can show the reason next to that file.
       */
      upload: async (taskId: string, file: File, onProgress: (sentBytes: number) => void) => {
        if (!file.size) throw new Error('This file is empty');
        if (file.size > UPLOAD_MAX_BYTES)
          throw new Error(`Files can be up to ${UPLOAD_MAX_BYTES / 1024 / 1024} MB`);
        const { uploadId } = await api.startUpload(taskId, {
          name: file.name,
          sizeBytes: file.size,
          mimeType: file.type || 'application/octet-stream',
        });
        let offset = 0;
        for (;;) {
          const piece = file.slice(offset, offset + UPLOAD_CHUNK_BYTES);
          const sent = await api.uploadPiece(
            uploadId,
            offset,
            new Blob([piece], { type: 'application/octet-stream' }),
          );
          if (sent.uploaded) {
            onProgress(file.size);
            return sent.uploaded;
          }
          // Google says how much it has; carry on from there.
          offset = sent.received > offset ? sent.received : offset + piece.size;
          onProgress(offset);
          if (offset >= file.size) throw new Error("The upload didn't finish");
        }
      },
      /** Quiet: discarding is tidying up. */
      discard: (uploadId: string) => api.discardUpload(uploadId).catch(() => null),
      attach: (taskId: string, uploadIds: string[]) =>
        run(
          async () => (await api.attachUploads(taskId, uploadIds)).files,
          uploadIds.length === 1
            ? 'File added to the task'
            : `${uploadIds.length} files added to the task`,
        ),
      remove: (fileId: string, name: string) =>
        run(() => api.removeTaskFile(fileId), `${name} removed`),
    },

    mailboxes: {
      list: () => act(() => api.listMailboxes()),
      sync: () => act(() => api.syncMailboxes()),
      add: (address: string, displayName: string) =>
        act(() => api.addMailbox(address, displayName), `${address} added`),
      access: (mailboxId: string) => act(() => api.mailboxAccess(mailboxId)),
      setAccess: (mailboxId: string, memberId: string, access: MailboxAccessLevel | 'none') =>
        act(
          () => api.setMailboxAccess(mailboxId, memberId, access),
          access === 'none' ? 'Access removed' : 'Access saved',
        ),
      remove: (mailboxId: string, address: string) =>
        act(() => api.removeMailbox(mailboxId), `${address} removed from the CRM`),
    },

    /** Shared inbox. Each returns null on failure (the error is shown in the banner). */
    inbox: {
      load: () => act(() => api.getInbox()),
      /** Quiet versions for auto-refresh: a missed round isn't worth a banner. */
      reload: () => api.getInbox().catch(() => null),
      reloadThread: (threadId: string) => api.getThread(threadId).catch(() => null),
      /** An attachment's file, or null (the reason is shown in the banner). */
      attachment: (attachmentId: string) => act(() => api.downloadAttachment(attachmentId)),
      /** For images inside emails: quiet, a missing image isn't worth a banner. */
      inlineImage: (attachmentId: string) => api.downloadAttachment(attachmentId).catch(() => null),
      /** Quiet: checking for new mail shouldn't raise a banner. */
      refresh: () => api.refreshInbox().catch(() => null),
      loadThread: (threadId: string) => act(() => api.getThread(threadId)),
      /** Quiet: a failure to mark read isn't worth a banner. */
      markRead: (threadId: string) => api.markThreadRead(threadId).catch(() => null),
      link: (threadId: string, projectId: string | null, label: string) =>
        act(
          () => api.linkThread(threadId, projectId),
          projectId ? `Conversation linked to ${label}` : 'Conversation unlinked',
        ),
      /** A project's conversations (project page). */
      projectEmails: (projectId: string) => act(() => api.getProjectEmails(projectId)),
      /** Give it to someone (they're notified), or take it back with null. */
      assign: (threadId: string, memberId: string | null, name: string) =>
        act(
          () => api.assignThread(threadId, memberId),
          memberId ? `Assigned to ${name}` : 'Assignment removed',
        ),
      tag: (threadId: string, tagId: string, on: boolean) =>
        act(() => api.tagThread(threadId, tagId, on)),
      createTag: (name: string, color: TagColor) =>
        act(async () => (await api.createTag(name, color)).tag, `Tag "${name}" created`),
      deleteTag: (tagId: string, name: string) =>
        act(() => api.deleteTag(tagId), `Tag "${name}" deleted`),
      action: (threadId: string, action: ThreadAction) =>
        act(() => api.threadAction(threadId, action), THREAD_ACTION_DONE[action]),
      reply: (threadId: string, input: ReplyInput, fromAddress: string) =>
        act(() => api.replyToThread(threadId, input), `Reply sent from the CRM via ${fromAddress}`),
      compose: (input: ComposeInput, fromAddress: string) =>
        act(() => api.composeEmail(input), `Email sent from the CRM via ${fromAddress}`),
    },

    resetDemo: () => {
      if (DEMO_MODE) void run(() => api.resetDemo(), 'Illustrative demo data restored');
    },

    /** Similar-record checks run in the browser on already-loaded data. */
    duplicates: {
      projects: (name: string, clientId: string) => findSimilarProjects(state, { name, clientId }),
      tasks: (title: string, projectId: string) => findSimilarTasks(state, { title, projectId }),
    },
  };
}

export type CRMController = ReturnType<typeof useCRM>;
