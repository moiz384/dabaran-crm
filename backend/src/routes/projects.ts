import { Router } from 'express';
import {
  DEPARTMENTS,
  type AssignPMResponse,
  type CreateProjectResponse,
  type Department,
  type ProjectInput,
} from '@dabaran/shared';
import { repo } from '../http/auth';
import { asBody, optionalEnum, optionalNumber, optionalString, requiredString } from '../http/body';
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

/** POST /api/projects/:projectId/assign-pm — Admin / Senior PM resolve the PM queue. */
projectRoutes.post('/projects/:projectId/assign-pm', async (req, res) => {
  const pmId = requiredString(asBody(req.body), 'pmId');
  const response: AssignPMResponse = await repo(res).assignProjectManager(
    req.params.projectId,
    pmId,
  );
  res.json(response);
});
