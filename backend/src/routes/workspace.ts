import { Router } from 'express';
import type { OkResponse, WorkspaceResponse } from '@dabaran/shared';
import { repo } from '../http/auth';

/** GET /api/workspace — everything the signed-in member can see. */
export const workspaceRoutes = Router();

workspaceRoutes.get('/workspace', async (_req, res) => {
  const repository = repo(res);
  const body: WorkspaceResponse = {
    actorId: repository.actorId,
    state: await repository.loadWorkspace(),
  };
  res.json(body);
});

/** POST /api/notifications/read-all — mark the member's notifications as read. */
workspaceRoutes.post('/notifications/read-all', async (_req, res) => {
  await repo(res).markAllNotificationsRead();
  const body: OkResponse = { ok: true };
  res.json(body);
});
