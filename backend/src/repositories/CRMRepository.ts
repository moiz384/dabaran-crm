import type {
  AssignPMResponse,
  AuditEntry,
  AvatarContentType,
  Client,
  ClientInput,
  CRMState,
  Member,
  MemberUpdate,
  Project,
  ProjectInput,
  StaffRecord,
  Task,
  TaskInput,
  TaskStatus,
} from '@dabaran/shared';

/**
 * Everything the API can do with CRM data, on behalf of ONE signed-in member (`actorId`).
 * A new repository is created per request by the auth middleware.
 *
 * Implementations:
 *   DemoRepository     → in-memory illustrative data (DEMO_MODE=true)
 *   SupabaseRepository → real database, protected by Row Level Security
 */
export interface CRMRepository {
  readonly actorId: string;

  /** All data the member may see. Notifications are only their own. */
  loadWorkspace(): Promise<CRMState>;

  createProject(input: ProjectInput): Promise<Project>;
  assignProjectManager(projectId: string, pmId: string): Promise<AssignPMResponse>;

  createTask(input: TaskInput): Promise<Task>;
  /** Add a comment and/or change status. */
  addTaskActivity(taskId: string, message: string, status?: TaskStatus): Promise<void>;

  createClient(input: ClientInput): Promise<Client>;

  markAllNotificationsRead(): Promise<void>;

  /** Admin only: change a staff member's role and/or department. */
  updateMember(memberId: string, changes: MemberUpdate): Promise<Member>;
  /** Admin only: everyone, including deactivated people and directory entries not signed in yet. */
  listPeople(): Promise<StaffRecord[]>;
  /** Admin only: newest sensitive changes first. */
  listAudit(): Promise<AuditEntry[]>;

  /** Store the member's profile photo (already validated) and return its public URL. */
  setAvatar(image: Buffer, contentType: AvatarContentType): Promise<string>;
  /** Remove the member's profile photo. */
  removeAvatar(): Promise<void>;
}
