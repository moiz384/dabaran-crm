import { Router } from 'express';
import {
  addAddresses,
  emailDomain,
  THREAD_ACTIONS,
  replyRecipients,
  replySubject,
  validateOutgoingAttachments,
  validateOutgoingEmail,
  type AnalysisResponse,
  type ComposeInput,
  type EmailAnalysis,
  type EmailAddress,
  type InboxResponse,
  type OkResponse,
  type ReplyInput,
  type ThreadAction,
  type ThreadResponse,
} from '@dabaran/shared';
import { repo } from '../http/auth';
import {
  asBody,
  attachmentList,
  optionalBoolean,
  optionalEnum,
  optionalString,
  requiredString,
  stringList,
} from '../http/body';
import { HttpError } from '../http/errors';
import type { AppConfig } from '../config';
import type { GoogleAuth } from '../google/auth';
import { analyseWithClaude } from '../ai/emailAnalysis';
import { analyseWithRules, clientDomain } from '../ai/emailRules';
import { serviceDb } from '../google/directorySync';
import { applyThreadAction } from '../google/mailActions';
import { sendSlowJson } from '../http/slowJson';
import { fetchAttachment, replyContext, sendThroughGmail } from '../google/mailSend';
import { loadBodies } from '../google/mailSync';
import { sanitizeComposedHtml } from '../mail/sanitize';
import { BUDGET, mailContext } from './mail';

/** Shared inbox (Figma W24–W26). Each person only gets the conversations they may read. */
export function inboxRoutes(config: AppConfig, auth: GoogleAuth | null) {
  const inboxRoutes = Router();

  /** GET /api/inbox — conversations (newest first) and the connected mailboxes. */
  inboxRoutes.get('/inbox', async (req, res) => {
    const body: InboxResponse = await repo(res).loadInbox();
    // Live sending needs the Google connection and the server's database key.
    if (!config.demoMode) body.sendingEnabled = Boolean(mailContext(config, auth, req, 0));
    res.json(body);
  });

  /** GET /api/inbox/attachments/:attachmentId — the file, fetched from Gmail. */
  inboxRoutes.get('/inbox/attachments/:attachmentId', async (req, res) => {
    // Found as the signed-in person only if they may read the message.
    const source = await repo(res).attachmentSource(req.params.attachmentId);
    if (!source) throw new HttpError(404, 'Attachment not found');
    const ctx = mailContext(config, auth, req, BUDGET.bodies);
    if (!ctx || !source.mailboxAddress || !source.gmailMessageId || !source.partId) {
      throw new HttpError(404, 'This attachment has no file content (demo mode).');
    }
    const file = await fetchAttachment(ctx, {
      mailboxAddress: source.mailboxAddress,
      gmailMessageId: source.gmailMessageId,
      partId: source.partId,
    });
    if (!file) throw new HttpError(404, 'Gmail no longer has this attachment');
    res.setHeader('Content-Type', source.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(source.filename)}`,
    );
    res.setHeader('Cache-Control', 'private, max-age=3600');
    // Shown inside the sandboxed email frame or downloaded: never run as a page of ours.
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file);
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

  /**
   * POST /api/inbox/threads/:threadId/action — archive, delete (to Trash), spam, star, mark
   * unread… on the person's own copies, applied in Gmail (live) or in memory (demo).
   */
  inboxRoutes.post('/inbox/threads/:threadId/action', async (req, res) => {
    const action = optionalEnum<ThreadAction>(asBody(req.body), 'action', THREAD_ACTIONS);
    if (!action) throw new HttpError(400, '"action" is required');
    const repository = repo(res);
    const ctx = mailContext(config, auth, req, BUDGET.send);
    if (!ctx) {
      res.json(await repository.threadAction(req.params.threadId, action));
      return;
    }
    // Reading it as the signed-in person proves they may see it.
    await repository.loadThread(req.params.threadId);
    await applyThreadAction(ctx, {
      threadId: req.params.threadId,
      action,
      myMailboxes: await repository.myMailboxes(),
    });
    const response: ThreadResponse = await repository.loadThread(req.params.threadId);
    res.json(response);
  });

  /** GET /api/inbox/threads/:threadId/analysis — the saved AI analysis, if any (free). */
  inboxRoutes.get('/inbox/threads/:threadId/analysis', async (req, res) => {
    const repository = repo(res);
    const open = await repository.loadThread(req.params.threadId);
    const analysis = await repository.latestAnalysis(req.params.threadId);
    const body: AnalysisResponse = {
      analysis,
      outdated: Boolean(analysis && analysis.messageCount < open.thread.messageCount),
    };
    res.json(body);
  });

  /**
   * POST /api/inbox/threads/:threadId/analysis — reads the conversation and suggests the client,
   * project, budget, dates and tasks: with the free built-in rules, or with Claude when
   * ANTHROPIC_API_KEY is set. Reuses the saved analysis unless there's newer mail or
   * { refresh: true }.
   */
  inboxRoutes.post('/inbox/threads/:threadId/analysis', async (req, res) => {
    const id = req.params.threadId;
    const refresh = optionalBoolean(asBody(req.body ?? {}), 'refresh') ?? false;
    const repository = repo(res);
    // Reading it as the signed-in person proves they may see it.
    let open = await repository.loadThread(id);
    const saved = await repository.latestAnalysis(id);
    if (!refresh && saved && saved.messageCount >= open.thread.messageCount) {
      const body: AnalysisResponse = { analysis: saved, outdated: false };
      res.json(body);
      return;
    }
    await sendSlowJson(res, async () => {
      // Claude needs the full emails, and bodies are only fetched from Gmail on first open.
      const ctx = mailContext(config, auth, req, BUDGET.bodies);
      if (ctx && (await loadBodies(ctx, id))) open = await repository.loadThread(id);
      const state = await repository.loadWorkspace();

      let analysis: EmailAnalysis;
      let tokens = { input: 0, output: 0 };
      if (config.anthropicApiKey) {
        const result = await analyseWithClaude(config.anthropicApiKey, {
          thread: open.thread,
          messages: open.messages,
          state,
        });
        analysis = result.analysis;
        tokens = { input: result.inputTokens, output: result.outputTokens };
      } else {
        // Free built-in rules (the default): learn from conversations linked from the same domain.
        const internalDomains = (await repository.myMailboxes()).map(m => emailDomain(m.address));
        const domain = clientDomain(open.messages, internalDomains);
        analysis = analyseWithRules({
          thread: open.thread,
          messages: open.messages,
          state,
          hints: domain ? await repository.domainHints(domain) : [],
          internalDomains,
        });
      }

      if (config.demoMode) {
        await repository.saveAnalysis(analysis);
      } else if (config.supabaseServiceRoleKey) {
        const { error } = await serviceDb(config).from('email_analyses').insert({
          thread_id: id,
          message_count: analysis.messageCount,
          result: analysis,
          model: analysis.model,
          input_tokens: tokens.input,
          output_tokens: tokens.output,
          created_by: repository.actorId,
        });
        if (error) console.error('Saving the email analysis failed', error.message);
      }
      const body: AnalysisResponse = { analysis, outdated: false };
      return body;
    });
  });

  /** POST /api/inbox/threads/:threadId/link — { projectId } links; { projectId: null } unlinks. */
  inboxRoutes.post('/inbox/threads/:threadId/link', async (req, res) => {
    const body = asBody(req.body);
    if (!('projectId' in body)) throw new HttpError(400, '"projectId" is required (null unlinks)');
    const projectId = optionalString(body, 'projectId') ?? null;
    const response: ThreadResponse = await repo(res).linkThread(req.params.threadId, projectId);
    res.json(response);
  });

  /**
   * POST /api/inbox/threads/:threadId/reply — sends through Gmail as the chosen mailbox (live),
   * or records it in memory (demo).
   */
  inboxRoutes.post('/inbox/threads/:threadId/reply', async (req, res) => {
    const body = asBody(req.body);
    const input: ReplyInput = {
      mailboxId: requiredString(body, 'mailboxId'),
      html: requiredString(body, 'html'),
      replyAll: optionalBoolean(body, 'replyAll') ?? false,
      cc: stringList(body, 'cc'),
      bcc: stringList(body, 'bcc'),
      attachments: attachmentList(body),
    };
    const repository = repo(res);
    const ctx = mailContext(config, auth, req, BUDGET.send);
    if (!ctx) {
      res.status(201).json(await repository.replyToThread(req.params.threadId, input));
      return;
    }

    // Reading it as the signed-in person proves they may see it.
    const open = await repository.loadThread(req.params.threadId);
    const mailboxes = await repository.myMailboxes();
    const mailbox = mailboxes.find(m => m.id === input.mailboxId);
    if (!mailbox) throw new HttpError(400, 'Mailbox not found');
    const reply = replyRecipients(open.messages, mailbox.address, input.replyAll === true);
    const to = reply.to;
    const cc = addAddresses(reply.cc, input.cc, to);
    const bcc = addAddresses([], input.bcc, [...to, ...cc]);
    const html = sanitizeComposedHtml(input.html);
    const subject = replySubject(open.messages[open.messages.length - 1]?.subject ?? '');
    validateOutgoingEmail({
      mailbox,
      to: to.map(a => a.email),
      cc: cc.map(a => a.email),
      bcc: bcc.map(a => a.email),
      html,
      subject,
      internalDomains: mailboxes.map(m => emailDomain(m.address)),
    });
    validateOutgoingAttachments(input.attachments ?? []);

    // The quote needs the answered email's body.
    await loadBodies(ctx, req.params.threadId);
    const { answering, gmailThreadId } = await replyContext(
      ctx.db,
      req.params.threadId,
      mailbox.id,
    );
    const threadId = await sendThroughGmail(ctx, {
      mailbox,
      to,
      cc,
      bcc,
      subject,
      html,
      answering,
      gmailThreadId,
      attachments: input.attachments ?? [],
      sentBy: repository.actorId,
    });
    const response: ThreadResponse = await repository.loadThread(threadId);
    res.status(201).json(response);
  });

  /** POST /api/inbox/compose — a new conversation, sent through Gmail (live). */
  inboxRoutes.post('/inbox/compose', async (req, res) => {
    const body = asBody(req.body);
    const input: ComposeInput = {
      mailboxId: requiredString(body, 'mailboxId'),
      to: stringList(body, 'to'),
      cc: stringList(body, 'cc'),
      bcc: stringList(body, 'bcc'),
      subject: requiredString(body, 'subject'),
      html: requiredString(body, 'html'),
      projectId: optionalString(body, 'projectId') ?? null,
      attachments: attachmentList(body),
    };
    const repository = repo(res);
    const ctx = mailContext(config, auth, req, BUDGET.send);
    if (!ctx) {
      res.status(201).json(await repository.composeEmail(input));
      return;
    }

    const mailboxes = await repository.myMailboxes();
    const mailbox = mailboxes.find(m => m.id === input.mailboxId);
    if (!mailbox) throw new HttpError(400, 'Mailbox not found');
    const asAddress = (email: string): EmailAddress => ({ name: '', email: email.trim() });
    const to = input.to.map(asAddress);
    const cc = (input.cc ?? []).map(asAddress);
    const bcc = (input.bcc ?? []).map(asAddress);
    const html = sanitizeComposedHtml(input.html);
    const subject = input.subject.trim();
    validateOutgoingEmail({
      mailbox,
      to: to.map(a => a.email),
      cc: cc.map(a => a.email),
      bcc: bcc.map(a => a.email),
      html,
      subject,
      internalDomains: mailboxes.map(m => emailDomain(m.address)),
    });
    validateOutgoingAttachments(input.attachments ?? []);

    const threadId = await sendThroughGmail(ctx, {
      mailbox,
      to,
      cc,
      bcc,
      subject,
      html,
      attachments: input.attachments ?? [],
      sentBy: repository.actorId,
    });
    const response: ThreadResponse = input.projectId
      ? await repository.linkThread(threadId, input.projectId)
      : await repository.loadThread(threadId);
    res.status(201).json(response);
  });

  return inboxRoutes;
}
