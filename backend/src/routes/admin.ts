import { Router } from 'express';
import type { AuditResponse, PeopleResponse } from '@dabaran/shared';
import { repo } from '../http/auth';

/** Admin-only pages: People & Roles and the audit log. Non-Admins get 403. */
export const adminRoutes = Router();

/** GET /api/admin/people — everyone, including deactivated and not-yet-signed-in people. */
adminRoutes.get('/admin/people', async (_req, res) => {
  const body: PeopleResponse = { people: await repo(res).listPeople() };
  res.json(body);
});

/** GET /api/admin/audit — the newest sensitive changes first. */
adminRoutes.get('/admin/audit', async (_req, res) => {
  const body: AuditResponse = { entries: await repo(res).listAudit() };
  res.json(body);
});
