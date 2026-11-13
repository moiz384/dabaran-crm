import { Router } from 'express';
import {
  ROLES,
  STAFF_DEPARTMENTS,
  type MemberUpdate,
  type UpdateMemberResponse,
} from '@dabaran/shared';
import { repo } from '../http/auth';
import { asBody, optionalEnum } from '../http/body';

/** Staff management (Admin only — enforced by the shared rules and the database). */
export const memberRoutes = Router();

/** PATCH /api/members/:memberId — change a staff member's role and/or department. */
memberRoutes.patch('/members/:memberId', async (req, res) => {
  const body = asBody(req.body);
  const changes: MemberUpdate = {
    role: optionalEnum(body, 'role', ROLES),
    // `"department": null` clears it; leaving the key out keeps the current value.
    department:
      body.department === null ? null : optionalEnum(body, 'department', STAFF_DEPARTMENTS),
  };
  const response: UpdateMemberResponse = {
    member: await repo(res).updateMember(req.params.memberId, changes),
  };
  res.json(response);
});
