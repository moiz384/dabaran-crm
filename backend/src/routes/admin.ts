import { Router } from 'express';
import type {
  AccountLinkRequest,
  AuditResponse,
  MailboxAccessRequest,
  MailboxAccessResponse,
  MailImportRequest,
  OkResponse,
  PeopleResponse,
} from '@dabaran/shared';
import { repo } from '../http/auth';
import { asBody, optionalBoolean, requiredString } from '../http/body';
import { HttpError } from '../http/errors';

/** Admin-only pages: People & Roles and the audit log. Non-Admins get 403. */
export const adminRoutes = Router();

/** GET /api/admin/people — everyone, including deactivated and not-yet-signed-in people. */
adminRoutes.get('/admin/people', async (_req, res) => {
  const body: PeopleResponse = await repo(res).listPeople();
  res.json(body);
});

/** PUT /api/admin/mail-import — { email, on }: keep someone's Gmail out of the CRM, or allow it. */
adminRoutes.put('/admin/mail-import', async (req, res) => {
  const body = asBody(req.body);
  const on = optionalBoolean(body, 'on');
  if (on === undefined) throw new HttpError(400, '"on" must be true or false');
  const input: MailImportRequest = { email: requiredString(body, 'email'), on };
  await repo(res).setMailImport(input.email, input.on);
  const response: OkResponse = { ok: true };
  res.json(response);
});

/**
 * POST /api/admin/account-links — { mainEmail, linkedEmail }: one person's two Google accounts
 * (same Employee ID). The linked one's Gmail comes into the main account's Inbox.
 */
adminRoutes.post('/admin/account-links', async (req, res) => {
  const body = asBody(req.body);
  const input: AccountLinkRequest = {
    mainEmail: requiredString(body, 'mainEmail'),
    linkedEmail: requiredString(body, 'linkedEmail'),
  };
  await repo(res).linkAccounts(input.mainEmail, input.linkedEmail);
  const response: OkResponse = { ok: true };
  res.json(response);
});

/** DELETE /api/admin/account-links/:email — undo a link (that account's mail leaves the CRM). */
adminRoutes.delete('/admin/account-links/:email', async (req, res) => {
  await repo(res).unlinkAccount(req.params.email);
  const response: OkResponse = { ok: true };
  res.json(response);
});

/** GET /api/admin/mailboxes/:id/access — who can read, or read and send from, a shared mailbox. */
adminRoutes.get('/admin/mailboxes/:id/access', async (req, res) => {
  const body: MailboxAccessResponse = await repo(res).mailboxAccess(req.params.id);
  res.json(body);
});

/** PUT /api/admin/mailboxes/:id/access — { memberId, access: 'none' | 'read' | 'send' }. */
adminRoutes.put('/admin/mailboxes/:id/access', async (req, res) => {
  const body = asBody(req.body);
  const access = requiredString(body, 'access');
  if (access !== 'none' && access !== 'read' && access !== 'send') {
    throw new HttpError(400, '"access" must be none, read or send');
  }
  const input: MailboxAccessRequest = { memberId: requiredString(body, 'memberId'), access };
  const response: MailboxAccessResponse = await repo(res).setMailboxAccess(
    req.params.id,
    input.memberId,
    input.access,
  );
  res.json(response);
});

/** DELETE /api/admin/mailboxes/:id — remove a shared address and its copies from the CRM. */
adminRoutes.delete('/admin/mailboxes/:id', async (req, res) => {
  await repo(res).removeSharedMailbox(req.params.id);
  const response: OkResponse = { ok: true };
  res.json(response);
});

/** GET /api/admin/audit — the newest sensitive changes first. */
adminRoutes.get('/admin/audit', async (_req, res) => {
  const body: AuditResponse = { entries: await repo(res).listAudit() };
  res.json(body);
});
