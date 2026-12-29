/**
 * Task files in the company shared drive "Dabaran CRM".
 *
 * The CRM acts as the dabaran.com Workspace admin (domain-wide delegation, Drive scope) — a
 * member of the shared drive — so staff don't need Drive access to upload. Files belong to
 * the shared drive, i.e. the company. Layout:
 *   Dabaran CRM / <Client> · <Project> / <Task>
 * Folder ids are remembered in drive_folders, so renaming a project or task in the CRM
 * doesn't create a second folder.
 *
 * Uploads use Google's resumable upload: the server opens a session, then passes the file on
 * piece by piece (each request stays under Vercel's 4.5 MB limit).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { emailDomain, SHARED_DRIVE_NAME } from '@dabaran/shared';
import { HttpError } from '../http/errors';
import { GOOGLE_SCOPES, type GoogleAuth } from './auth';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';

export interface DriveContext {
  auth: GoogleAuth;
  vercelOidcToken: string | undefined;
  /** The Workspace admin the CRM acts as (a member of the shared drive). */
  account: string;
  db: SupabaseClient;
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  webViewLink: string;
}

/** The dabaran.com admin from GOOGLE_DIRECTORY_ADMINS (the shared drive lives there). */
export function driveAccount(admins: string[]): string | null {
  return admins.find(a => emailDomain(a) === 'dabaran.com') ?? admins[0] ?? null;
}

async function token(ctx: DriveContext) {
  return ctx.auth.accessToken(ctx.vercelOidcToken, ctx.account, [GOOGLE_SCOPES.drive]);
}

async function googleError(res: Response, doing: string): Promise<HttpError> {
  const text = await res.text().catch(() => '');
  let message = text.slice(0, 200);
  try {
    message = (JSON.parse(text) as { error?: { message?: string } }).error?.message || message;
  } catch {
    // not JSON
  }
  return new HttpError(502, `Google Drive couldn't ${doing}: ${message || `HTTP ${res.status}`}`);
}

async function driveJson<T>(ctx: DriveContext, url: string, init: RequestInit, doing: string) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${await token(ctx)}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
  if (!res.ok) throw await googleError(res, doing);
  return (await res.json()) as T;
}

const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
/** Drive allows almost anything in names; keep them tidy and short. */
const folderName = (s: string) =>
  s
    .replace(/[\r\n/\\]+/g, ' ')
    .trim()
    .slice(0, 120) || 'Untitled';

let sharedDriveId: string | null = null;

/** The id of the "Dabaran CRM" shared drive; a clear message when it doesn't exist yet. */
export async function findSharedDrive(ctx: DriveContext): Promise<string> {
  if (sharedDriveId) return sharedDriveId;
  const params = new URLSearchParams({
    q: `name = ${quote(SHARED_DRIVE_NAME)}`,
    pageSize: '10',
    fields: 'drives(id,name)',
  });
  const body = await driveJson<{ drives?: { id: string }[] }>(
    ctx,
    `${API}/drives?${params}`,
    {},
    'find the shared drive',
  );
  const id = body.drives?.[0]?.id;
  if (!id) {
    throw new HttpError(
      503,
      `Create a shared drive named "${SHARED_DRIVE_NAME}" in Google Drive (as ${ctx.account}) so files can be uploaded`,
    );
  }
  sharedDriveId = id;
  return id;
}

/** A folder under `parentId`, made once and remembered under `key`. */
async function folder(ctx: DriveContext, key: string, parentId: string, name: string) {
  const known = await ctx.db.from('drive_folders').select('folder_id').eq('key', key).maybeSingle();
  if (known.error) throw new Error(known.error.message);
  if (known.data) return (known.data as { folder_id: string }).folder_id;
  const made = await driveJson<{ id: string }>(
    ctx,
    `${API}/files?supportsAllDrives=true&fields=id`,
    {
      method: 'POST',
      body: JSON.stringify({ name: folderName(name), mimeType: FOLDER, parents: [parentId] }),
    },
    'create a folder',
  );
  // Two uploads at once may both make it; keep the first one saved.
  const saved = await ctx.db
    .from('drive_folders')
    .upsert({ key, folder_id: made.id }, { onConflict: 'key', ignoreDuplicates: true })
    .select('folder_id');
  if (saved.error) throw new Error(saved.error.message);
  if (saved.data?.length) return made.id;
  const winner = await ctx.db.from('drive_folders').select('folder_id').eq('key', key).single();
  if (winner.error) throw new Error(winner.error.message);
  return (winner.data as { folder_id: string }).folder_id;
}

/** Dabaran CRM / <Client> · <Project> / <Task> */
export async function taskFolder(
  ctx: DriveContext,
  where: {
    projectId: string;
    taskId: string;
    projectName: string;
    clientName: string;
    taskTitle: string;
  },
): Promise<string> {
  const root = await findSharedDrive(ctx);
  const project = await folder(
    ctx,
    `project:${where.projectId}`,
    root,
    `${where.clientName} · ${where.projectName}`,
  );
  return folder(ctx, `task:${where.taskId}`, project, where.taskTitle);
}

/** Opens a resumable upload into `parentId`; returns Google's private upload address. */
export async function startUpload(
  ctx: DriveContext,
  parentId: string,
  file: { name: string; mimeType: string; sizeBytes: number },
): Promise<string> {
  const params = new URLSearchParams({
    uploadType: 'resumable',
    supportsAllDrives: 'true',
    fields: 'id,name,mimeType,size,webViewLink',
  });
  const res = await fetch(`${UPLOAD}?${params}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await token(ctx)}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': file.mimeType,
      'X-Upload-Content-Length': String(file.sizeBytes),
    },
    body: JSON.stringify({ name: file.name, parents: [parentId] }),
  });
  if (!res.ok) throw await googleError(res, 'start the upload');
  const location = res.headers.get('location');
  if (!location) throw new HttpError(502, 'Google Drive gave no upload address');
  return location;
}

/**
 * Sends bytes [offset, offset + bytes.length) of a `total`-byte file. Google answers 308 with
 * what it has so far, or 200/201 with the file once it's complete.
 */
export async function sendPiece(
  sessionUrl: string,
  bytes: Buffer,
  offset: number,
  total: number,
): Promise<{ received: number; file?: DriveFile }> {
  const end = offset + bytes.length - 1;
  const res = await fetch(sessionUrl, {
    method: 'PUT',
    headers: { 'Content-Range': `bytes ${offset}-${end}/${total}` },
    body: new Uint8Array(bytes),
  });
  if (res.status === 308) {
    const range = res.headers.get('range')?.match(/bytes=0-(\d+)/);
    return { received: range ? Number(range[1]) + 1 : 0 };
  }
  if (res.ok) return { received: total, file: (await res.json()) as DriveFile };
  if (res.status === 404 || res.status === 410)
    throw new HttpError(410, 'The upload expired. Please try again.');
  throw await googleError(res, 'save the file');
}

/** Moves a file to the shared drive's bin (recoverable there for 30 days). */
export async function trashFile(ctx: DriveContext, fileId: string): Promise<void> {
  await driveJson(
    ctx,
    `${API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=id`,
    { method: 'PATCH', body: JSON.stringify({ trashed: true }) },
    'move the file to the bin',
  );
}
