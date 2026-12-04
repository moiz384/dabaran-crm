/**
 * End-to-end API tests: start the real Express app (demo mode) on a random port and call it
 * over HTTP, exactly like the frontend does. Run with: npm test -w @dabaran/backend
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createServer, type Server } from 'node:http';
import {
  AVATAR_MAX_BYTES,
  DEMO_USER_HEADER,
  type AssignPMResponse,
  type AuditResponse,
  type AvatarResponse,
  type CreateProjectResponse,
  type CreateTaskResponse,
  type ErrorResponse,
  type PeopleResponse,
  type UpdateMemberResponse,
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

  test('Admin sets role and department; others cannot', async () => {
    const ok = await call<UpdateMemberResponse>('PATCH', '/api/members/prod-1', 'admin-1', {
      role: 'pm',
      department: 'Content',
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.member.role, 'pm');
    assert.equal(ok.body.member.department, 'Content');

    const cleared = await call<UpdateMemberResponse>('PATCH', '/api/members/prod-1', 'admin-1', {
      department: null,
    });
    assert.equal(cleared.body.member.department, undefined);
    assert.equal(cleared.body.member.role, 'pm', 'role untouched when omitted');

    const notAdmin = await call<ErrorResponse>('PATCH', '/api/members/pm-1', 'senior-1', {
      department: 'SEO',
    });
    assert.equal(notAdmin.status, 400);
    assert.match(notAdmin.body.error, /Only an Admin/);

    const ownRole = await call<ErrorResponse>('PATCH', '/api/members/admin-1', 'admin-1', {
      role: 'pm',
    });
    assert.match(ownRole.body.error, /own role/);

    const badDept = await call<ErrorResponse>('PATCH', '/api/members/pm-1', 'admin-1', {
      department: 'Dev Team',
    });
    assert.equal(badDept.status, 400);
    assert.match(badDept.body.error, /department/);
  });

  test('People & Roles and the audit log are Admin-only; changes are recorded', async () => {
    await call('POST', '/api/demo/reset');
    const people = await call<PeopleResponse>('GET', '/api/admin/people', 'admin-1');
    assert.equal(people.status, 200);
    assert.ok(people.body.people.length > 0);
    assert.ok(people.body.people.every(p => p.status === 'active'));

    for (const path of ['/api/admin/people', '/api/admin/audit']) {
      const denied = await call<ErrorResponse>('GET', path, 'senior-1');
      assert.equal(denied.status, 403, path);
      assert.match(denied.body.error, /Only Admins/);
    }

    await call('PATCH', '/api/members/prod-2', 'admin-1', { role: 'pm' });
    const audit = await call<AuditResponse>('GET', '/api/admin/audit', 'admin-1');
    assert.equal(audit.status, 200);
    const [latest] = audit.body.entries;
    assert.equal(latest.action, 'role_changed');
    assert.equal(latest.actorName, 'Alex Smith');
    assert.equal(latest.target, 'Taylor Cole');
    assert.equal(latest.detail, 'Production → Project Manager');
    await call('POST', '/api/demo/reset');
  });

  describe('profile photo', () => {
    // Smallest valid PNG signature + a few bytes is enough for the signature check.
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

    function upload(bytes: Buffer, contentType: string, user = 'pm-1') {
      return fetch(base + '/api/me/avatar', {
        method: 'PUT',
        headers: { 'Content-Type': contentType, [DEMO_USER_HEADER]: user },
        body: bytes,
      });
    }

    test('upload is visible to every member, then can be removed', async () => {
      const res = await upload(PNG, 'image/png');
      assert.equal(res.status, 200);
      const { avatarUrl } = (await res.json()) as AvatarResponse;
      assert.match(avatarUrl ?? '', /^data:image\/png;base64,/);

      // Another member sees pm-1's photo in the shared member list.
      const seen = await call<WorkspaceResponse>('GET', '/api/workspace', 'prod-1');
      assert.equal(seen.body.state.members.find(m => m.id === 'pm-1')?.avatarUrl, avatarUrl);

      const removed = await call<AvatarResponse>('DELETE', '/api/me/avatar', 'pm-1');
      assert.deepEqual(removed.body, { avatarUrl: null });
      const after = await call<WorkspaceResponse>('GET', '/api/workspace', 'pm-1');
      assert.equal(after.body.state.members.find(m => m.id === 'pm-1')?.avatarUrl, null);
    });

    test('rejects non-image types, fake images and oversized files', async () => {
      assert.equal((await upload(PNG, 'application/pdf')).status, 415);
      const fake = await upload(Buffer.from('<svg onload=alert(1)>'), 'image/png');
      assert.equal(fake.status, 400);
      assert.match(((await fake.json()) as ErrorResponse).error, /not a valid image/);
      const huge = Buffer.concat([PNG, Buffer.alloc(AVATAR_MAX_BYTES)]);
      assert.equal((await upload(huge, 'image/png')).status, 413);
    });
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

  test('refuses accounts outside the company Google Workspaces', async () => {
    // Stand-in for Supabase Auth: every token belongs to a personal Gmail account.
    const fakeAuth = createServer((_req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ id: 'u1', aud: 'authenticated', email: 'someone@gmail.com' }));
    });
    await new Promise<void>(resolve => fakeAuth.listen(0, '127.0.0.1', resolve));
    const authUrl = `http://127.0.0.1:${(fakeAuth.address() as AddressInfo).port}`;
    const { server, url } = await startServer({
      ...LIVE_UNCONFIGURED,
      supabaseUrl: authUrl,
      supabasePublishableKey: 'x',
    });
    try {
      const res = await fetch(url + '/api/workspace', { headers: { Authorization: 'Bearer t' } });
      assert.equal(res.status, 403);
      const body = (await res.json()) as { error: string };
      assert.match(body.error, /dabaran\.com or kinetic-flow\.com/);
    } finally {
      server.close();
      fakeAuth.close();
    }
  });
});
