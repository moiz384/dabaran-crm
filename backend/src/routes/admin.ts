import { Router } from 'express';
import type { AuditResponse, MailImportRequest, OkResponse, PeopleResponse } from '@dabaran/shared';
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

/** GET /api/admin/audit — the newest sensitive changes first. */
adminRoutes.get('/admin/audit', async (_req, res) => {
  const body: AuditResponse = { entries: await repo(res).listAudit() };
  res.json(body);
});
