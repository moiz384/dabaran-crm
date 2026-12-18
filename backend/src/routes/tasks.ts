import { Router } from 'express';
import {
  PRIORITIES,
  TASK_STATUSES,
  type CreateTaskResponse,
  type OkResponse,
  type TaskInput,
  type TaskUpdate,
} from '@dabaran/shared';
import { repo } from '../http/auth';
import {
  asBody,
  definedOnly,
  optionalEnum,
  optionalString,
  patchNullableString,
  patchString,
  requiredString,
} from '../http/body';

export const taskRoutes = Router();

/** POST /api/tasks — create and assign a task. */
taskRoutes.post('/tasks', async (req, res) => {
  const body = asBody(req.body);
  const input: TaskInput = {
    title: requiredString(body, 'title'),
    projectId: requiredString(body, 'projectId'),
    assigneeId: requiredString(body, 'assigneeId'),
    requestedBy: optionalString(body, 'requestedBy'),
    purpose: optionalString(body, 'purpose'),
    description: optionalString(body, 'description'),
    priority: optionalEnum(body, 'priority', PRIORITIES),
    plannedStart: optionalString(body, 'plannedStart') ?? null,
    dueDate: optionalString(body, 'dueDate') ?? null,
  };
  const response: CreateTaskResponse = { task: await repo(res).createTask(input) };
  res.status(201).json(response);
});

/**
 * PATCH /api/tasks/:taskId — change details (assignee, creator, the project's PM, managers).
 * Giving it to someone else isn't for the assignee themselves. Send only what changes.
 */
taskRoutes.patch('/tasks/:taskId', async (req, res) => {
  const body = asBody(req.body);
  const changes: TaskUpdate = definedOnly({
    title: patchString(body, 'title'),
    description: patchString(body, 'description'),
    requestedBy: patchString(body, 'requestedBy'),
    purpose: patchString(body, 'purpose'),
    priority: optionalEnum(body, 'priority', PRIORITIES),
    plannedStart: patchNullableString(body, 'plannedStart'),
    dueDate: patchNullableString(body, 'dueDate'),
    assigneeId: patchString(body, 'assigneeId'),
  });
  const response: CreateTaskResponse = {
    task: await repo(res).updateTask(req.params.taskId, changes),
  };
  res.json(response);
});

/** POST /api/tasks/:taskId/activity — add a comment and/or change status. */
taskRoutes.post('/tasks/:taskId/activity', async (req, res) => {
  const body = asBody(req.body);
  await repo(res).addTaskActivity(
    req.params.taskId,
    optionalString(body, 'message') ?? '',
    optionalEnum(body, 'status', TASK_STATUSES),
  );
  const response: OkResponse = { ok: true };
  res.json(response);
});
