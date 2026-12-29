import express, { Router, type Request } from 'express';
import {
  UPLOAD_CHUNK_BYTES,
  UPLOAD_MAX_BYTES,
  type OkResponse,
  type StartUploadResponse,
  type TaskFileResponse,
  type TaskFilesResponse,
  type UploadChunkResponse,
} from '@dabaran/shared';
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
import { asBody, optionalString, requiredString } from '../http/body';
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

/** An upload in progress. Live: a drive_uploads row; demo: kept in memory. */
interface Upload {
  taskId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  createdBy: string;
}

/**
 * Files and links on tasks. Live, files go to the company shared drive (google/drive.ts);
 * in demo mode nothing leaves the server and the "file" only remembers its name and size.
 */
export function taskFileRoutes(config: AppConfig, auth: GoogleAuth | null) {
  const router = Router();
  const demoUploads = new Map<string, Upload & { received: number }>();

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
    const upload: Upload = {
      taskId: task.id,
      name,
      mimeType,
      sizeBytes,
      createdBy: userId(res),
    };

    let uploadId: string;
    if (config.demoMode) {
      uploadId = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      demoUploads.set(uploadId, { ...upload, received: 0 });
    } else {
      const ctx = drive(req);
      const parent = await taskFolder(ctx, {
        projectId: task.projectId,
        taskId: task.id,
        projectName,
        clientName,
        taskTitle: task.title,
      });
      const sessionUrl = await startUpload(ctx, parent, upload);
      const row = await ctx.db
        .from('drive_uploads')
        .insert({
          task_id: task.id,
          session_url: sessionUrl,
          name,
          mime_type: mimeType,
          size_bytes: sizeBytes,
          created_by: upload.createdBy,
        })
        .select('id')
        .single();
      if (row.error) throw new Error(row.error.message);
      uploadId = (row.data as { id: string }).id;
    }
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
      const me = userId(res);

      let upload: Upload;
      let sessionUrl: string | null = null;
      let ctx: DriveContext | null = null;
      if (config.demoMode) {
        const found = demoUploads.get(req.params.uploadId);
        if (!found || found.createdBy !== me) throw new HttpError(404, 'Upload not found');
        upload = found;
      } else {
        ctx = drive(req);
        const row = await ctx.db
          .from('drive_uploads')
          .select('*')
          .eq('id', req.params.uploadId)
          .eq('created_by', me)
          .maybeSingle();
        if (row.error) throw new Error(row.error.message);
        if (!row.data) throw new HttpError(404, 'Upload not found');
        const r = row.data as Record<string, string>;
        upload = {
          taskId: r.task_id,
          name: r.name,
          mimeType: r.mime_type,
          sizeBytes: Number(r.size_bytes),
          createdBy: r.created_by,
        };
        sessionUrl = r.session_url;
      }

      const end = offset + bytes.length;
      if (end > upload.sizeBytes) throw new HttpError(400, 'More data than the file size');
      if (end < upload.sizeBytes && bytes.length !== UPLOAD_CHUNK_BYTES)
        throw new HttpError(400, `Send the file in pieces of ${UPLOAD_CHUNK_BYTES} bytes`);

      let received: number;
      let done: { url: string; driveFileId: string | null; name: string; mimeType: string };
      if (config.demoMode) {
        const demo = demoUploads.get(req.params.uploadId)!;
        if (offset !== demo.received) throw new HttpError(409, 'Pieces arrived out of order');
        demo.received = end;
        received = end;
        if (end < upload.sizeBytes) {
          const response: UploadChunkResponse = { received };
          return void res.json(response);
        }
        demoUploads.delete(req.params.uploadId);
        done = {
          url: `https://drive.google.com/drive/search?q=${encodeURIComponent(upload.name)}`,
          driveFileId: null,
          name: upload.name,
          mimeType: upload.mimeType,
        };
      } else {
        const piece = await sendPiece(sessionUrl!, bytes, offset, upload.sizeBytes);
        received = piece.received;
        if (!piece.file) {
          const response: UploadChunkResponse = { received };
          return void res.json(response);
        }
        await ctx!.db.from('drive_uploads').delete().eq('id', req.params.uploadId);
        done = {
          url: piece.file.webViewLink,
          driveFileId: piece.file.id,
          name: piece.file.name,
          mimeType: piece.file.mimeType,
        };
      }

      const file = await repo(res).addTaskFile(upload.taskId, {
        kind: 'drive',
        name: done.name,
        url: done.url,
        driveFileId: done.driveFileId,
        mimeType: done.mimeType,
        sizeBytes: upload.sizeBytes,
      });
      const response: UploadChunkResponse = { received, file };
      res.json(response);
    },
  );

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
