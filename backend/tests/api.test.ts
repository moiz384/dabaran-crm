/**
 * End-to-end API tests: start the real Express app (demo mode) on a random port and call it
 * over HTTP, exactly like the frontend does. Run with: npm test -w @dabaran/backend
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import {
  DEMO_USER_HEADER,
  type AssignPMResponse,
  type CreateProjectResponse,
  type CreateTaskResponse,
  type ErrorResponse,
  type WorkspaceResponse,
} from '@dabaran/shared';
import { createApp } from '../src/createApp';
import type { AppConfig } from '../src/config';

const DEMO: AppConfig = { port: 0, demoMode: true, supabaseUrl: '', supabasePublishableKey: '' };
const LIVE_UNCONFIGURED: AppConfig = { ...DEMO, demoMode: false };

function startServer(config: AppConfig): Promise<{ server: Server; url: string }> {
  return new Promise(resolve => {
    const server = createApp(config).listen(0, () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

describe('demo mode API', () => {
  let server: Server;
  let base: string;

  before(async () => ({ server, url: base } = await startServer(DEMO)));
  after(() => server.close());

  async function call<T>(method: string, path: string, user = 'senior-1', body?: unknown) {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', [DEMO_USER_HEADER]: user },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as T };
  }

  test('health reports demo mode without authentication', async () => {
    const res = await fetch(base + '/api/health');
    assert.deepEqual(await res.json(), { ok: true, mode: 'demo' });
  });

  test('workspace returns data and only the caller’s notifications', async () => {
    const { status, body } = await call<WorkspaceResponse>('GET', '/api/workspace', 'pm-1');
    assert.equal(status, 200);
    assert.equal(body.actorId, 'pm-1');
    assert.ok(body.state.projects.length > 0);
    assert.ok(body.state.notices.every(n => n.recipientId === 'pm-1'));
  });

  test('unknown demo user is rejected', async () => {
    const { status, body } = await call<ErrorResponse>('GET', '/api/workspace', 'nobody');
    assert.equal(status, 401);
    assert.match(body.error, /Unknown demo user/);
  });

  test('Production project → Senior PM queue → first assignment wins', async () => {
    await call('POST', '/api/demo/reset');
    const { body: ws } = await call<WorkspaceResponse>('GET', '/api/workspace', 'prod-1');
    const clientId = ws.state.clients[0].id;

    // Production tries to pick a PM; the API ignores it.
    const created = await call<CreateProjectResponse>('POST', '/api/projects', 'prod-1', {
      name: 'API test project',
      clientId,
      category: 'SEO',
      pmId: 'pm-1',
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.project.pmId, null);
    const projectId = created.body.project.id;

    // Every Senior PM is notified.
    for (const senior of ['senior-1', 'senior-2']) {
      const { body } = await call<WorkspaceResponse>('GET', '/api/workspace', senior);
      assert.ok(
        body.state.notices.some(n => n.type === 'project_unassigned' && n.targetId === projectId),
      );
    }

    // Production cannot resolve the queue.
    const denied = await call<ErrorResponse>(
      'POST',
      `/api/projects/${projectId}/assign-pm`,
      'prod-1',
      { pmId: 'pm-2' },
    );
    assert.equal(denied.status, 400);
    assert.match(denied.body.error, /Only Admin or Senior PM/);

    // First Senior PM assigns; the second sees who did it.
    const first = await call<AssignPMResponse>(
      'POST',
      `/api/projects/${projectId}/assign-pm`,
      'senior-1',
      { pmId: 'pm-2' },
    );
    assert.equal(first.body.status, 'assigned');
    const second = await call<AssignPMResponse>(
      'POST',
      `/api/projects/${projectId}/assign-pm`,
      'senior-2',
      { pmId: 'pm-1' },
    );
    assert.equal(second.body.status, 'already_assigned');
    assert.ok(second.body.assignedByName);
    assert.ok(second.body.assignedToName);
  });

  test('task create → status change records activity and start date', async () => {
    const { body: ws } = await call<WorkspaceResponse>('GET', '/api/workspace');
    const created = await call<CreateTaskResponse>('POST', '/api/tasks', 'senior-1', {
      title: 'Write API docs',
      projectId: ws.state.projects[0].id,
      assigneeId: 'prod-1',
      requestedBy: 'Director',
      purpose: 'Handover',
      priority: 'high',
    });
    assert.equal(created.status, 201);
    const taskId = created.body.task.id;

    const update = await call('POST', `/api/tasks/${taskId}/activity`, 'prod-1', {
      message: 'Started',
      status: 'in_progress',
    });
    assert.equal(update.status, 200);

    const { body } = await call<WorkspaceResponse>('GET', '/api/workspace', 'prod-1');
    const task = body.state.tasks.find(t => t.id === taskId)!;
    assert.equal(task.status, 'in_progress');
    assert.ok(task.startedAt);
    assert.equal(body.state.activities.filter(a => a.taskId === taskId).length, 3);
  });

  test('invalid input is rejected with a readable message', async () => {
    const badEnum = await call<ErrorResponse>('POST', '/api/tasks', 'senior-1', {
      title: 'x',
      projectId: 'project-1',
      assigneeId: 'prod-1',
      priority: 'whenever',
    });
    assert.equal(badEnum.status, 400);
    assert.match(badEnum.body.error, /priority/);

    const badBudget = await call<ErrorResponse>('POST', '/api/projects', 'senior-1', {
      name: 'X',
      clientId: 'client-1',
      category: 'PPC',
      budgetUsd: -5,
    });
    assert.equal(badBudget.status, 400);
    assert.match(badBudget.body.error, /Invalid budget/);

    const noClientName = await call<ErrorResponse>('POST', '/api/clients', 'senior-1', {
      legalName: ' ',
    });
    assert.equal(noClientName.status, 400);
  });

  test('mark all read clears the caller’s unread notifications', async () => {
    await call('POST', '/api/notifications/read-all', 'senior-1');
    const { body } = await call<WorkspaceResponse>('GET', '/api/workspace', 'senior-1');
    assert.ok(body.state.notices.every(n => n.readAt));
  });

  test('payment webhook stays disabled', async () => {
    const res = await fetch(base + '/api/payment-portal/webhook', { method: 'POST' });
    assert.equal(res.status, 501);
  });

  test('unknown routes return 404 JSON', async () => {
    const { status, body } = await call<ErrorResponse>('GET', '/api/nope');
    assert.equal(status, 404);
    assert.match(body.error, /No route/);
  });
});

describe('live mode API', () => {
  test('refuses requests when Supabase is not configured', async () => {
    const { server, url } = await startServer(LIVE_UNCONFIGURED);
    try {
      const res = await fetch(url + '/api/workspace');
      assert.equal(res.status, 503);
      const health = await fetch(url + '/api/health');
      assert.deepEqual(await health.json(), { ok: true, mode: 'live' });
    } finally {
      server.close();
    }
  });

  test('requires a bearer token', async () => {
    const config = {
      ...LIVE_UNCONFIGURED,
      supabaseUrl: 'http://127.0.0.1:1',
      supabasePublishableKey: 'x',
    };
    const { server, url } = await startServer(config);
    try {
      const res = await fetch(url + '/api/workspace');
      assert.equal(res.status, 401);
      assert.deepEqual(await res.json(), { error: 'Sign in is required' });
    } finally {
      server.close();
    }
  });
});
