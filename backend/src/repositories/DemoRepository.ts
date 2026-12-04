/**
 * In-memory repository for DEMO_MODE.
 * Uses the same business rules as production (@dabaran/shared) on illustrative seed data.
 * Data lives only while the server runs; POST /api/demo/reset restores the seed.
 */
import {
  addTaskActivity,
  assignPendingPM,
  createClient,
  createProject,
  createTask,
  markNotificationsRead,
  updateMember,
  AUDIT_ACTION_LABEL,
  canManageStaff,
  ROLE_LABEL,
  type AssignPMResponse,
  type AuditAction,
  type AuditEntry,
  type AvatarContentType,
  type ClientInput,
  type CRMState,
  type Member,
  type MemberUpdate,
  type ProjectInput,
  type StaffRecord,
  type TaskInput,
  type TaskStatus,
} from '@dabaran/shared';
import { seedAudit, seedCRM } from '../data/seed';
import { HttpError } from '../http/errors';
import type { CRMRepository } from './CRMRepository';

/** Default persona when a demo request does not say who it is. */
export const DEFAULT_DEMO_USER = 'senior-1';

/** The single shared in-memory data set for one running server. */
export interface DemoStore {
  state: CRMState;
  /** Newest first, like the database's audit_log. */
  audit: AuditEntry[];
  reset(): void;
}

export function createDemoStore(): DemoStore {
  const store: DemoStore = {
    state: seedCRM(),
    audit: seedAudit(),
    reset() {
      store.state = seedCRM();
      store.audit = seedAudit();
    },
  };
  return store;
}

export class DemoRepository implements CRMRepository {
  constructor(
    private readonly store: DemoStore,
    readonly actorId: string,
  ) {}

  async loadWorkspace(): Promise<CRMState> {
    const { state } = this.store;
    // Mirror the database policy: members only receive their own notifications.
    return { ...state, notices: state.notices.filter(n => n.recipientId === this.actorId) };
  }

  async createProject(input: ProjectInput) {
    const result = createProject(this.store.state, this.actorId, input);
    this.store.state = result.state;
    const pm = this.name(result.project.pmId);
    this.audit(
      'project_created',
      this.projectLabel(result.project.id),
      pm ? `PM: ${pm}` : 'No PM yet',
    );
    return result.project;
  }

  async assignProjectManager(projectId: string, pmId: string): Promise<AssignPMResponse> {
    const result = assignPendingPM(this.store.state, this.actorId, projectId, pmId);
    this.store.state = result.state;
    if (result.status === 'assigned') {
      this.audit('pm_assigned', this.projectLabel(projectId), this.name(pmId) ?? '');
    }
    return {
      status: result.status,
      assignedByName: result.assignedBy?.name ?? null,
      assignedToName: result.assignedTo?.name ?? null,
    };
  }

  async createTask(input: TaskInput) {
    const result = createTask(this.store.state, this.actorId, input);
    this.store.state = result.state;
    return result.task;
  }

  async addTaskActivity(taskId: string, message: string, status?: TaskStatus) {
    this.store.state = addTaskActivity(this.store.state, this.actorId, taskId, message, status);
  }

  async createClient(input: ClientInput) {
    const result = createClient(this.store.state, this.actorId, input);
    this.store.state = result.state;
    return result.client;
  }

  async markAllNotificationsRead() {
    this.store.state = markNotificationsRead(this.store.state, this.actorId);
  }

  async updateMember(memberId: string, changes: MemberUpdate) {
    const before = this.store.state.members.find(m => m.id === memberId);
    const result = updateMember(this.store.state, this.actorId, memberId, changes);
    this.store.state = result.state;
    const after = result.member;
    if (before && before.role !== after.role) {
      this.audit(
        'role_changed',
        after.name,
        `${ROLE_LABEL[before.role]} → ${ROLE_LABEL[after.role]}`,
      );
    }
    if (before && before.department !== after.department) {
      this.audit(
        'department_changed',
        after.name,
        `${before.department ?? 'Not set'} → ${after.department ?? 'Not set'}`,
      );
    }
    return result.member;
  }

  async listPeople(): Promise<StaffRecord[]> {
    this.requireAdmin();
    return this.store.state.members.map(m => ({
      id: m.id,
      name: m.name,
      email: m.email ?? null,
      role: m.role,
      department: m.department ?? null,
      jobTitle: m.jobTitle ?? null,
      avatarUrl: m.avatarUrl ?? null,
      status: 'active',
      managedByGoogle: m.managedByGoogle === true,
    }));
  }

  async listAudit(): Promise<AuditEntry[]> {
    this.requireAdmin();
    return this.store.audit;
  }

  private requireAdmin() {
    const actor = this.store.state.members.find(m => m.id === this.actorId);
    if (!actor || !canManageStaff(actor.role)) {
      throw new HttpError(403, 'Only Admins can see staff management and the audit log');
    }
  }

  private name(memberId: string | null | undefined) {
    return this.store.state.members.find(m => m.id === memberId)?.name ?? null;
  }

  private projectLabel(projectId: string) {
    const { state } = this.store;
    const project = state.projects.find(p => p.id === projectId);
    const client = state.clients.find(c => c.id === project?.clientId);
    return `${client?.brandName || client?.legalName || 'Unknown client'} · ${project?.name ?? ''}`;
  }

  private audit(action: AuditAction, target: string, detail: string) {
    this.store.audit = [
      {
        id: `audit-${Date.now()}-${this.store.audit.length + 1}`,
        at: new Date().toISOString(),
        action,
        actorId: this.actorId,
        actorName: this.name(this.actorId) ?? AUDIT_ACTION_LABEL[action],
        target,
        detail,
      },
      ...this.store.audit,
    ].slice(0, 500);
  }

  /** Demo photos are kept in memory as data URLs (no file storage in demo mode). */
  async setAvatar(image: Buffer, contentType: AvatarContentType) {
    const avatarUrl = `data:${contentType};base64,${image.toString('base64')}`;
    this.patchOwnMember({ avatarUrl });
    return avatarUrl;
  }

  async removeAvatar() {
    this.patchOwnMember({ avatarUrl: null });
  }

  private patchOwnMember(changes: Partial<Member>) {
    const { state } = this.store;
    this.store.state = {
      ...state,
      members: state.members.map(m => (m.id === this.actorId ? { ...m, ...changes } : m)),
    };
  }
}
