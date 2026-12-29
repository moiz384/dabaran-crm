import express, { Router, type Request } from 'express';
import {
  UPLOAD_CHUNK_BYTES,
  UPLOAD_MAX_BYTES,
  type OkResponse,
  type StartUploadResponse,
  type TaskFileResponse,
  type TaskFilesResponse,
  type UploadChunkResponse,
  type UploadedFile,
} from '@dabaran/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppConfig } from '../config';
import type { GoogleAuth } from '../google/auth';
import { serviceDb } from '../google/directorySync';
import {
  driveAccount,
  sendPiece,
  startUpload,
  taskFolder,
  trashFile,
  type DriveContext,
} from '../google/drive';
import { repo, userId } from '../http/auth';
import { asBody, optionalString, requiredString, stringList } from '../http/body';
import { HttpError } from '../http/errors';
import { vercelOidcToken } from './google';

/** "C:\\fakepath\\Report.pdf" → "Report.pdf"; at most 300 characters. */
const fileName = (s: string) =>
  s
    .split(/[\\/]/)
    .pop()!
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 300);

/** An upload: in progress, or finished and waiting to be added to the task. */
interface Upload {
  id: string;
  taskId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  createdBy: string;
  /** Google's private upload address (live only). */
  sessionUrl: string | null;
  /** Demo only: bytes so far. */
  received: number;
  /** Set once the file is in Drive. */
  url: string | null;
  driveFileId: string | null;
}

/** Where uploads are kept: drive_uploads live (server only), a Map in demo mode. */
interface UploadStore {
  create(u: Omit<Upload, 'id' | 'received' | 'url' | 'driveFileId'>): Promise<string>;
  /** Only the caller's own uploads. */
  get(id: string, createdBy: string): Promise<Upload | null>;
  progress(id: string, received: number): Promise<void>;
  complete(
    id: string,
    done: { url: string; driveFileId: string | null; name: string },
  ): Promise<void>;
  remove(id: string): Promise<void>;
}

function demoUploadStore(): UploadStore {
  const uploads = new Map<string, Upload>();
  return {
    async create(u) {
      const id = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      uploads.set(id, { ...u, id, received: 0, url: null, driveFileId: null });
      return id;
    },
    async get(id, createdBy) {
      const u = uploads.get(id);
      return u && u.createdBy === createdBy ? u : null;
    },
    async progress(id, received) {
      uploads.get(id)!.received = received;
    },
    async complete(id, done) {
      Object.assign(uploads.get(id)!, done, { received: uploads.get(id)!.sizeBytes });
    },
    async remove(id) {
      uploads.delete(id);
    },
  };
}

function liveUploadStore(db: SupabaseClient): UploadStore {
  const check = <T>(r: { data: T; error: { message: string } | null }) => {
    if (r.error) throw new Error(r.error.message);
    return r.data;
  };
  return {
    async create(u) {
      const row = check(
        await db
          .from('drive_uploads')
          .insert({
            task_id: u.taskId,
            session_url: u.sessionUrl,
            name: u.name,
            mime_type: u.mimeType,
            size_bytes: u.sizeBytes,
            created_by: u.createdBy,
          })
          .select('id')
          .single(),
      ) as { id: string };
      return row.id;
    },
    async get(id, createdBy) {
      const r = check(
        await db
          .from('drive_uploads')
          .select('*')
          .eq('id', id)
          .eq('created_by', createdBy)
          .maybeSingle(),
      ) as Record<string, string | null> | null;
      if (!r) return null;
      return {
        id: r.id!,
        taskId: r.task_id!,
        name: r.name!,
        mimeType: r.mime_type!,
        sizeBytes: Number(r.size_bytes),
        createdBy: r.created_by!,
        sessionUrl: r.session_url,
        received: 0,
        url: r.web_view_link,
        driveFileId: r.drive_file_id,
      };
    },
    async progress() {
      // Google keeps count; nothing to store.
    },
    async complete(id, done) {
      check(
        await db
          .from('drive_uploads')
          .update({
            web_view_link: done.url,
            drive_file_id: done.driveFileId,
            name: done.name,
            completed_at: new Date().toISOString(),
          })
          .eq('id', id),
      );
    },
    async remove(id) {
      check(await db.from('drive_uploads').delete().eq('id', id));
    },
  };
}

const toUploaded = (u: Upload): UploadedFile => ({
  uploadId: u.id,
  name: u.name,
  url: u.url!,
  mimeType: u.mimeType,
  sizeBytes: u.sizeBytes,
});

/**
 * Files and links on tasks. Live, files go to the company shared drive (google/drive.ts);
 * in demo mode nothing leaves the server and the "file" only remembers its name and size.
 * Uploading puts a file in the task's Drive folder; "attach" then puts it on the task.
 */
export function taskFileRoutes(config: AppConfig, auth: GoogleAuth | null) {
  const router = Router();
  const demoUploads = config.demoMode ? demoUploadStore() : null;
  const store = (req: Request) => demoUploads ?? liveUploadStore(drive(req).db);

  function drive(req: Request): DriveContext {
    const account = driveAccount(config.googleDirectoryAdmins);
    if (!auth || !account || !config.supabaseServiceRoleKey) {
      throw new HttpError(503, "Google Drive isn't connected to the CRM yet");
    }
    return { auth, account, vercelOidcToken: vercelOidcToken(req), db: serviceDb(config) };
  }

  /** GET /api/tasks/:taskId/files */
  router.get('/tasks/:taskId/files', async (req, res) => {
    const body: TaskFilesResponse = { files: await repo(res).listTaskFiles(req.params.taskId) };
    res.json(body);
  });

  /** POST /api/tasks/:taskId/files/links — a live guest post, a Sheet already in Drive… */
  router.post('/tasks/:taskId/files/links', async (req, res) => {
    const body = asBody(req.body);
    const raw = requiredString(body, 'url').trim();
    let url: URL;
    try {
      url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
    } catch {
      throw new HttpError(400, "That doesn't look like a web address");
    }
    if (url.protocol !== 'https:') throw new HttpError(400, 'Links must start with https://');
    const name = (optionalString(body, 'name') ?? '').trim().slice(0, 300);
    const file = await repo(res).addTaskFile(req.params.taskId, {
      kind: 'link',
      name: name || `${url.hostname}${url.pathname === '/' ? '' : url.pathname}`.slice(0, 300),
      url: url.toString(),
    });
    const response: TaskFileResponse = { file };
    res.status(201).json(response);
  });

  /** POST /api/tasks/:taskId/files/uploads — opens an upload into the task's Drive folder. */
  router.post('/tasks/:taskId/files/uploads', async (req, res) => {
    const body = asBody(req.body);
    const name = fileName(requiredString(body, 'name'));
    const sizeBytes = body.sizeBytes;
    const mimeType = (optionalString(body, 'mimeType') || 'application/octet-stream').slice(0, 200);
    if (!name) throw new HttpError(400, 'The file needs a name');
    if (typeof sizeBytes !== 'number' || !Number.isInteger(sizeBytes) || sizeBytes <= 0)
      throw new HttpError(400, 'That file is empty');
    if (sizeBytes > UPLOAD_MAX_BYTES)
      throw new HttpError(413, `Files can be up to ${UPLOAD_MAX_BYTES / 1024 / 1024} MB`);
    // Also checks the task exists and the caller can see it.
    const { task, projectName, clientName } = await repo(res).taskForFiles(req.params.taskId);

    let sessionUrl: string | null = null;
    if (!config.demoMode) {
      const ctx = drive(req);
      const parent = await taskFolder(ctx, {
        projectId: task.projectId,
        taskId: task.id,
        projectName,
        clientName,
        taskTitle: task.title,
      });
      sessionUrl = await startUpload(ctx, parent, { name, mimeType, sizeBytes });
    }
    const uploadId = await store(req).create({
      taskId: task.id,
      name,
      mimeType,
      sizeBytes,
      createdBy: userId(res),
      sessionUrl,
    });
    const response: StartUploadResponse = { uploadId };
    res.status(201).json(response);
  });

  /** PUT /api/file-uploads/:uploadId?offset=N — the next piece of the file (raw bytes). */
  router.put(
    '/file-uploads/:uploadId',
    express.raw({ type: () => true, limit: UPLOAD_CHUNK_BYTES + 64 * 1024 }),
    async (req, res) => {
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const offset = Number(req.query.offset);
      if (!Number.isInteger(offset) || offset < 0) throw new HttpError(400, 'Missing offset');
      if (!bytes.length) throw new HttpError(400, 'No file data');
      const uploads = store(req);
      const upload = await uploads.get(req.params.uploadId, userId(res));
      if (!upload) throw new HttpError(404, 'Upload not found');
      if (upload.url) throw new HttpError(409, 'This file is already uploaded');

      const end = offset + bytes.length;
      if (end > upload.sizeBytes) throw new HttpError(400, 'More data than the file size');
      if (end < upload.sizeBytes && bytes.length !== UPLOAD_CHUNK_BYTES)
        throw new HttpError(400, `Send the file in pieces of ${UPLOAD_CHUNK_BYTES} bytes`);

      let received: number;
      let done: { url: string; driveFileId: string | null; name: string } | null = null;
      if (config.demoMode) {
        if (offset !== upload.received) throw new HttpError(409, 'Pieces arrived out of order');
        received = end;
        await uploads.progress(upload.id, received);
        if (end === upload.sizeBytes) {
          done = {
            url: `https://drive.google.com/drive/search?q=${encodeURIComponent(upload.name)}`,
            driveFileId: null,
            name: upload.name,
          };
        }
      } else {
        const piece = await sendPiece(upload.sessionUrl!, bytes, offset, upload.sizeBytes);
        received = piece.received;
        if (piece.file) {
          done = { url: piece.file.webViewLink, driveFileId: piece.file.id, name: piece.file.name };
        }
      }
      if (!done) {
        const response: UploadChunkResponse = { received };
        return void res.json(response);
      }
      await uploads.complete(upload.id, done);
      const response: UploadChunkResponse = {
        received,
        uploaded: toUploaded({ ...upload, ...done }),
      };
      res.json(response);
    },
  );

  /** DELETE /api/file-uploads/:uploadId — discard an upload; a finished one goes to Drive's bin. */
  router.delete('/file-uploads/:uploadId', async (req, res) => {
    const uploads = store(req);
    const upload = await uploads.get(req.params.uploadId, userId(res));
    if (!upload) throw new HttpError(404, 'Upload not found');
    if (!config.demoMode && upload.driveFileId) {
      await trashFile(drive(req), upload.driveFileId).catch(e =>
        console.error('Could not move the Drive file to the bin', e),
      );
    }
    await uploads.remove(upload.id);
    const response: OkResponse = { ok: true };
    res.json(response);
  });

  /** POST /api/tasks/:taskId/files/attach — put finished uploads on the task. */
  router.post('/tasks/:taskId/files/attach', async (req, res) => {
    const body = asBody(req.body);
    const ids = stringList(body, 'uploadIds');
    if (!ids.length) throw new HttpError(400, 'Choose the files to add');
    const uploads = store(req);
    const me = userId(res);
    const found = await Promise.all(ids.map(id => uploads.get(id, me)));
    for (const u of found) {
      if (!u || u.taskId !== req.params.taskId) throw new HttpError(404, 'Upload not found');
      if (!u.url) throw new HttpError(409, `${u.name} hasn't finished uploading`);
    }
    const files = [];
    for (const u of found as Upload[]) {
      files.push(
        await repo(res).addTaskFile(u.taskId, {
          kind: 'drive',
          name: u.name,
          url: u.url!,
          driveFileId: u.driveFileId,
          mimeType: u.mimeType,
          sizeBytes: u.sizeBytes,
        }),
      );
      await uploads.remove(u.id);
    }
    const response: TaskFilesResponse = { files };
    res.json(response);
  });

  /** DELETE /api/task-files/:fileId — off the task; a Drive file goes to the drive's bin. */
  router.delete('/task-files/:fileId', async (req, res) => {
    const removed = await repo(res).removeTaskFile(req.params.fileId);
    if (!config.demoMode && removed.driveFileId) {
      // Best effort: it's already off the task; an admin can tidy Drive if this fails.
      await trashFile(drive(req), removed.driveFileId).catch(e =>
        console.error('Could not move the Drive file to the bin', e),
      );
    }
    const response: OkResponse = { ok: true };
    res.json(response);
  });

  return router;
}
