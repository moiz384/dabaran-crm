/**
 * HTTP contract between frontend and backend.
 *
 * Every endpoint lives under /api and speaks JSON. Errors always look like `{ "error": "message" }`.
 *
 * | Method | Path                                   | Body                 | Response               |
 * | ------ | -------------------------------------- | -------------------- | ---------------------- |
 * | GET    | /api/health                            | –                    | HealthResponse         |
 * | GET    | /api/workspace                         | –                    | WorkspaceResponse      |
 * | POST   | /api/projects                          | ProjectInput         | CreateProjectResponse  |
 * | POST   | /api/projects/:projectId/assign-pm     | AssignPMRequest      | AssignPMResponse       |
 * | POST   | /api/tasks                             | TaskInput            | CreateTaskResponse     |
 * | POST   | /api/tasks/:taskId/activity            | TaskActivityRequest  | OkResponse             |
 * | POST   | /api/clients                           | ClientInput          | CreateClientResponse   |
 * | POST   | /api/notifications/read-all            | –                    | OkResponse             |
 * | POST   | /api/demo/reset            (demo only) | –                    | OkResponse             |
 * | POST   | /api/payment-portal/webhook            | portal event         | 501 until verified     |
 *
 * Authentication:
 *   live mode → `Authorization: Bearer <Supabase access token>`
 *   demo mode → `X-Demo-User: <member id>` (ignored outside demo mode)
 */
import type { Client, CRMState, Project, Task, TaskStatus } from './domain';

export const DEMO_USER_HEADER = 'X-Demo-User';

export type ApiMode = 'demo' | 'live';

export interface HealthResponse {
  ok: true;
  mode: ApiMode;
}

/** Everything the signed-in member can see. Notifications are only the member's own. */
export interface WorkspaceResponse {
  actorId: string;
  state: CRMState;
}

export interface CreateProjectResponse {
  project: Project;
}

export interface CreateTaskResponse {
  task: Task;
}

export interface CreateClientResponse {
  client: Client;
}

export interface TaskActivityRequest {
  /** Comment text; may be empty when only the status changes. */
  message: string;
  status?: TaskStatus;
}

export interface AssignPMRequest {
  pmId: string;
}

/**
 * `assigned`          → this request set the PM.
 * `already_assigned`  → another Senior PM got there first; names say who assigned whom.
 */
export interface AssignPMResponse {
  status: 'assigned' | 'already_assigned';
  assignedByName: string | null;
  assignedToName: string | null;
}

export interface OkResponse {
  ok: true;
}

export interface ErrorResponse {
  error: string;
}
