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
  type AssignPMResponse,
  type AvatarContentType,
  type ClientInput,
  type CRMState,
  type Member,
  type MemberUpdate,
  type ProjectInput,
  type TaskInput,
  type TaskStatus,
} from '@dabaran/shared';
import { seedCRM } from '../data/seed';
import type { CRMRepository } from './CRMRepository';

/** Default persona when a demo request does not say who it is. */
export const DEFAULT_DEMO_USER = 'senior-1';

/** The single shared in-memory data set for one running server. */
export interface DemoStore {
  state: CRMState;
  reset(): void;
}

export function createDemoStore(): DemoStore {
  const store: DemoStore = {
    state: seedCRM(),
    reset() {
      store.state = seedCRM();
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
    return result.project;
  }

  async assignProjectManager(projectId: string, pmId: string): Promise<AssignPMResponse> {
    const result = assignPendingPM(this.store.state, this.actorId, projectId, pmId);
    this.store.state = result.state;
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
    const result = updateMember(this.store.state, this.actorId, memberId, changes);
    this.store.state = result.state;
    return result.member;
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
