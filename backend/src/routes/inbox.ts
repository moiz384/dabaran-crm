import { Router } from 'express';
import type {
  ComposeInput,
  InboxResponse,
  OkResponse,
  ReplyInput,
  ThreadResponse,
} from '@dabaran/shared';
import { repo } from '../http/auth';
import { asBody, optionalBoolean, optionalString, requiredString, stringList } from '../http/body';
import { HttpError } from '../http/errors';
import type { AppConfig } from '../config';
import type { GoogleAuth } from '../google/auth';
import { loadBodies } from '../google/mailSync';
import { BUDGET, mailContext } from './mail';

/** Shared inbox (Figma W24–W26). Each person only gets the conversations they may read. */
export function inboxRoutes(config: AppConfig, auth: GoogleAuth | null) {
  const inboxRoutes = Router();

  /** GET /api/inbox — conversations (newest first) and the connected mailboxes. */
  inboxRoutes.get('/inbox', async (_req, res) => {
    const body: InboxResponse = await repo(res).loadInbox();
    res.json(body);
  });

  /** GET /api/inbox/threads/:threadId — one conversation with every message. */
  inboxRoutes.get('/inbox/threads/:threadId', async (req, res) => {
    // Loading it as the signed-in person first proves they're allowed to read it.
    let body: ThreadResponse = await repo(res).loadThread(req.params.threadId);
    // Bodies aren't imported; fetch the missing ones from Gmail the first time it's opened.
    const ctx = mailContext(config, auth, req, BUDGET.bodies);
    if (ctx && (await loadBodies(ctx, req.params.threadId))) {
      body = await repo(res).loadThread(req.params.threadId);
    }
    res.json(body);
  });

  /** POST /api/inbox/threads/:threadId/read */
  inboxRoutes.post('/inbox/threads/:threadId/read', async (req, res) => {
    await repo(res).markThreadRead(req.params.threadId);
    const body: OkResponse = { ok: true };
    res.json(body);
  });

  /** POST /api/inbox/threads/:threadId/link — { projectId } links; { projectId: null } unlinks. */
  inboxRoutes.post('/inbox/threads/:threadId/link', async (req, res) => {
    const body = asBody(req.body);
    if (!('projectId' in body)) throw new HttpError(400, '"projectId" is required (null unlinks)');
    const projectId = optionalString(body, 'projectId') ?? null;
    const response: ThreadResponse = await repo(res).linkThread(req.params.threadId, projectId);
    res.json(response);
  });

  /** POST /api/inbox/threads/:threadId/reply */
  inboxRoutes.post('/inbox/threads/:threadId/reply', async (req, res) => {
    const body = asBody(req.body);
    const input: ReplyInput = {
      mailboxId: requiredString(body, 'mailboxId'),
      html: requiredString(body, 'html'),
      replyAll: optionalBoolean(body, 'replyAll') ?? false,
    };
    const response: ThreadResponse = await repo(res).replyToThread(req.params.threadId, input);
    res.status(201).json(response);
  });

  /** POST /api/inbox/compose — a new conversation. */
  inboxRoutes.post('/inbox/compose', async (req, res) => {
    const body = asBody(req.body);
    const input: ComposeInput = {
      mailboxId: requiredString(body, 'mailboxId'),
      to: stringList(body, 'to'),
      cc: stringList(body, 'cc'),
      subject: requiredString(body, 'subject'),
      html: requiredString(body, 'html'),
      projectId: optionalString(body, 'projectId') ?? null,
    };
    const response: ThreadResponse = await repo(res).composeEmail(input);
    res.status(201).json(response);
  });

  return inboxRoutes;
}
