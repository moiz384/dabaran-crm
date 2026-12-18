import { Router } from 'express';
import {
  DEPARTMENTS,
  PROJECT_STATUSES,
  type ProjectUpdate,
  type AssignPMResponse,
  type CreateProjectResponse,
  type Department,
  type ProjectInput,
} from '@dabaran/shared';
import { repo } from '../http/auth';
import {
  asBody,
  definedOnly,
  optionalEnum,
  optionalNumber,
  optionalString,
  patchNullableNumber,
  patchNullableString,
  patchString,
  requiredString,
} from '../http/body';
import { HttpError } from '../http/errors';

export const projectRoutes = Router();

/** POST /api/projects — any role may create; Production's PM choice is ignored. */
projectRoutes.post('/projects', async (req, res) => {
  const body = asBody(req.body);
  const category = optionalEnum<Department>(body, 'category', DEPARTMENTS);
  if (!category) throw new HttpError(400, '"category" is required');

  const input: ProjectInput = {
    name: requiredString(body, 'name'),
    clientId: requiredString(body, 'clientId'),
    category,
    description: optionalString(body, 'description'),
    budgetUsd: optionalNumber(body, 'budgetUsd'),
    pmId: optionalString(body, 'pmId') ?? null,
    plannedStart: optionalString(body, 'plannedStart') ?? null,
    dueDate: optionalString(body, 'dueDate') ?? null,
  };
  const response: CreateProjectResponse = { project: await repo(res).createProject(input) };
  res.status(201).json(response);
});

/**
 * PATCH /api/projects/:projectId — change details and status (Admins, Senior PMs, the project's
 * PM); `pmId` hands it to another PM (Admins and Senior PMs). Send only what changes.
 */
projectRoutes.patch('/projects/:projectId', async (req, res) => {
  const body = asBody(req.body);
  const changes: ProjectUpdate = definedOnly({
    name: patchString(body, 'name'),
    category: optionalEnum<Department>(body, 'category', DEPARTMENTS),
    description: patchString(body, 'description'),
    budgetUsd: patchNullableNumber(body, 'budgetUsd'),
    status: optionalEnum(body, 'status', PROJECT_STATUSES),
    plannedStart: patchNullableString(body, 'plannedStart'),
    dueDate: patchNullableString(body, 'dueDate'),
    pmId: patchString(body, 'pmId'),
  });
  const response: CreateProjectResponse = {
    project: await repo(res).updateProject(req.params.projectId, changes),
  };
  res.json(response);
});

/** POST /api/projects/:projectId/assign-pm — Admin / Senior PM resolve the PM queue. */
projectRoutes.post('/projects/:projectId/assign-pm', async (req, res) => {
  const pmId = requiredString(asBody(req.body), 'pmId');
  const response: AssignPMResponse = await repo(res).assignProjectManager(
    req.params.projectId,
    pmId,
  );
  res.json(response);
});
