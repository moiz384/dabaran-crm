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
  type CreateClientResponse,
  type CreateProjectResponse,
  type CreateTaskResponse,
  type ErrorResponse,
  type GoogleStatusResponse,
  type InboxResponse,
  type MailboxAccessResponse,
  type MailboxesResponse,
  type PeopleResponse,
  type ThreadResponse,
  type UpdateMemberResponse,
  type WorkspaceResponse,
  type CreateTagResponse,
  type StartUploadResponse,
  type TaskFileResponse,
  type TaskFilesResponse,
  type UploadChunkResponse,
  UPLOAD_CHUNK_BYTES,
  UPLOAD_MAX_BYTES,
} from '@dabaran/shared';
import { createApp } from '../src/createApp';
import { sanitizeComposedHtml, sanitizeReceivedHtml } from '../src/mail/sanitize';
import type { AppConfig } from '../src/config';

const NO_GOOGLE = {
  serviceAccountEmail: '',
  projectNumber: '',
  workloadIdentityPoolId: '',
  workloadIdentityProviderId: '',
};
const DEMO: AppConfig = {
  port: 0,
  demoMode: true,
  supabaseUrl: '',
  supabasePublishableKey: '',
  google: NO_GOOGLE,
  supabaseServiceRoleKey: '',
  googleDirectoryAdmins: [],
  cronSecret: '',
  appUrl: '',
};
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

  test('SEO review: executives submit, the manager approves, the Sr. SEO gets it', async () => {
    const step = (who: string, status: string, message = '') =>
      call<ErrorResponse>('POST', '/api/tasks/task-8/activity', who, { message, status });
    const notices = async (who: string) =>
      (await call<WorkspaceResponse>('GET', '/api/workspace', who)).body.state.notices.filter(
        n => n.targetId === 'task-8' && !n.resolvedAt,
      );

    // Bilal (SEO Executive) can't approve or complete his own work on an SEO project.
    for (const status of ['qa_approved', 'completed', 'sent_to_client']) {
      const denied = await step('prod-3', status);
      assert.equal(denied.status, 400);
      assert.match(denied.body.error, /submit it for review/);
    }

    // He submits it; Samira (the project's PM) is asked to review it.
    assert.equal((await step('prod-3', 'in_review', 'Three posts live')).status, 200);
    assert.ok((await notices('pm-3')).some(n => n.title === 'Ready for review'));

    // She asks for changes; he hears about it.
    assert.equal((await step('pm-3', 'changes_requested', 'Swap the second blog')).status, 200);
    assert.ok((await notices('prod-3')).some(n => n.title === 'Changes requested'));

    // Resubmitted and approved: the SEO Senior PM (Haris) gets it, Management's Nadia doesn't.
    await step('prod-3', 'in_review');
    assert.equal((await step('pm-3', 'qa_approved')).status, 200);
    assert.ok((await notices('senior-2')).some(n => n.title === 'Ready for client'));
    assert.ok(!(await notices('senior-1')).some(n => n.title === 'Ready for client'));

    // Haris sends it to the client and completes it once they approve.
    assert.equal((await step('senior-2', 'sent_to_client')).status, 200);
    assert.equal((await step('senior-2', 'completed')).status, 200);

    // Outside SEO, Production can still complete their own work.
    assert.equal(
      (await call('POST', '/api/tasks/task-6/activity', 'prod-1', { status: 'completed' })).status,
      200,
    );
  });

  test('SEO task types: link building has a link type, others do not', async () => {
    const created = await call<CreateTaskResponse>('POST', '/api/tasks', 'pm-3', {
      title: 'Guest post on a travel blog',
      projectId: 'project-3',
      assigneeId: 'prod-3',
      taskType: 'link_building',
      taskSubtype: 'guest_post',
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.task.taskType, 'link_building');
    assert.equal(created.body.task.taskSubtype, 'guest_post');

    // Changing the type away from link building drops the link type.
    const edited = await call<CreateTaskResponse>(
      'PATCH',
      `/api/tasks/${created.body.task.id}`,
      'pm-3',
      { taskType: 'meta_tags' },
    );
    assert.equal(edited.status, 200);
    assert.equal(edited.body.task.taskType, 'meta_tags');
    assert.equal(edited.body.task.taskSubtype, null);

    const wrongPair = await call<ErrorResponse>('POST', '/api/tasks', 'pm-3', {
      title: 'Audit',
      projectId: 'project-3',
      assigneeId: 'prod-3',
      taskType: 'seo_audit',
      taskSubtype: 'guest_post',
    });
    assert.equal(wrongPair.status, 400);
    assert.match(wrongPair.body.error, /link type/);

    const unknown = await call<ErrorResponse>('POST', '/api/tasks', 'pm-3', {
      title: 'x',
      projectId: 'project-3',
      assigneeId: 'prod-3',
      taskType: 'social_posts',
    });
    assert.equal(unknown.status, 400);
  });

  test('task files: links, uploads in pieces, and who can remove them', async () => {
    const files = async () =>
      (await call<TaskFilesResponse>('GET', '/api/tasks/task-7/files', 'prod-3')).body.files;
    const piece = (uploadId: string, offset: number, bytes: number, user = 'prod-3') =>
      fetch(`${base}/api/file-uploads/${uploadId}?offset=${offset}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream', [DEMO_USER_HEADER]: user },
        body: new Uint8Array(bytes),
      }).then(async r => ({ status: r.status, body: (await r.json()) as UploadChunkResponse }));

    // A link: https is added when missing; a name comes from the address.
    const link = await call<TaskFileResponse>('POST', '/api/tasks/task-7/files/links', 'prod-3', {
      url: 'docs.google.com/spreadsheets/d/abc',
    });
    assert.equal(link.status, 201);
    assert.equal(link.body.file.url, 'https://docs.google.com/spreadsheets/d/abc');
    assert.equal(link.body.file.name, 'docs.google.com/spreadsheets/d/abc');
    const notHttps = await call<ErrorResponse>('POST', '/api/tasks/task-7/files/links', 'prod-3', {
      url: 'http://example.com',
    });
    assert.equal(notHttps.status, 400);

    // A file just over one piece: two pieces, in order, full-size first.
    const size = UPLOAD_CHUNK_BYTES + 10;
    const started = await call<StartUploadResponse>(
      'POST',
      '/api/tasks/task-7/files/uploads',
      'prod-3',
      {
        name: 'C:\\fakepath\\keywords.xlsx',
        sizeBytes: size,
        mimeType: 'application/vnd.ms-excel',
      },
    );
    assert.equal(started.status, 201);
    const id = started.body.uploadId;
    assert.equal((await piece(id, 0, 1000)).status, 400); // a middle piece must be full size
    assert.equal((await piece(id, 0, UPLOAD_CHUNK_BYTES, 'pm-3')).status, 404); // someone else's
    const first = await piece(id, 0, UPLOAD_CHUNK_BYTES);
    assert.deepEqual(first.body, { received: UPLOAD_CHUNK_BYTES });
    assert.equal((await piece(id, 0, UPLOAD_CHUNK_BYTES)).status, 409); // out of order
    const last = await piece(id, UPLOAD_CHUNK_BYTES, 10);
    assert.equal(last.status, 200);
    assert.equal(last.body.uploaded?.name, 'keywords.xlsx');
    assert.equal(last.body.uploaded?.sizeBytes, size);
    assert.ok(last.body.uploaded?.url.startsWith('https://'));
    assert.equal((await piece(id, UPLOAD_CHUNK_BYTES, 10)).status, 409); // already uploaded

    // In Drive, not on the task until it's added.
    assert.deepEqual(
      (await files()).map(f => f.name),
      ['docs.google.com/spreadsheets/d/abc'],
    );
    const notMine = await call('POST', '/api/tasks/task-7/files/attach', 'pm-3', {
      uploadIds: [id],
    });
    assert.equal(notMine.status, 404);
    const wrongTask = await call('POST', '/api/tasks/task-8/files/attach', 'prod-3', {
      uploadIds: [id],
    });
    assert.equal(wrongTask.status, 404);

    // A second upload, discarded instead.
    const other = await call<StartUploadResponse>(
      'POST',
      '/api/tasks/task-7/files/uploads',
      'prod-3',
      { name: 'draft.txt', sizeBytes: 5 },
    );
    await piece(other.body.uploadId, 0, 5);
    assert.equal(
      (await call('DELETE', `/api/file-uploads/${other.body.uploadId}`, 'prod-3')).status,
      200,
    );

    const attached = await call<TaskFilesResponse>(
      'POST',
      '/api/tasks/task-7/files/attach',
      'prod-3',
      {
        uploadIds: [id],
      },
    );
    assert.equal(attached.status, 200);
    assert.equal(attached.body.files[0].name, 'keywords.xlsx');
    assert.equal(
      (await call('POST', '/api/tasks/task-7/files/attach', 'prod-3', { uploadIds: [id] })).status,
      404,
    ); // only once

    const tooBig = await call<ErrorResponse>('POST', '/api/tasks/task-7/files/uploads', 'prod-3', {
      name: 'huge.zip',
      sizeBytes: UPLOAD_MAX_BYTES + 1,
    });
    assert.equal(tooBig.status, 413);

    assert.deepEqual(
      (await files()).map(f => [f.kind, f.name]),
      [
        ['link', 'docs.google.com/spreadsheets/d/abc'],
        ['drive', 'keywords.xlsx'],
      ],
    );
    const { body: ws } = await call<WorkspaceResponse>('GET', '/api/workspace', 'pm-3');
    assert.ok(
      ws.state.activities.some(
        a => a.taskId === 'task-7' && a.message === 'Added a file: keywords.xlsx',
      ),
    );

    // Someone else can't remove it; the project's PM can.
    const fileId = attached.body.files[0].id;
    assert.equal((await call('DELETE', `/api/task-files/${fileId}`, 'prod-1')).status, 403);
    assert.equal((await call('DELETE', `/api/task-files/${fileId}`, 'pm-3')).status, 200);
    assert.deepEqual(
      (await files()).map(f => f.kind),
      ['link'],
    );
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
    // Members who signed in are active; directory-only accounts (Nadia's second one) aren't.
    assert.ok(
      people.body.people
        .filter(p => !p.id.startsWith('directory:'))
        .every(p => p.status === 'active'),
    );

    for (const path of ['/api/admin/people', '/api/admin/audit']) {
      const denied = await call<ErrorResponse>('GET', path, 'senior-1');
      assert.equal(denied.status, 403, path);
      assert.match(denied.body.error, /Only Admins/);
    }

    const google = await call<GoogleStatusResponse>('GET', '/api/admin/google/status', 'admin-1');
    assert.equal(google.status, 200);
    assert.match(google.body.checks[0].detail, /Demo mode/);
    assert.equal((await call('GET', '/api/admin/google/status', 'pm-1')).status, 403);
    const sync = await call<ErrorResponse>('POST', '/api/admin/google/directory-sync', 'admin-1', {
      apply: false,
    });
    assert.equal(sync.status, 400);
    assert.match(sync.body.error, /Demo mode/);
    // Scheduled jobs need Vercel's secret.
    const cron = await fetch(base + '/api/cron/directory-sync');
    assert.equal(cron.status, 401);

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

  describe('shared inbox', () => {
    test('linked conversations are shared; unlinked ones only reach their mailbox readers, even for Admins', async () => {
      await call('POST', '/api/demo/reset');
      const ids = async (user: string) =>
        (await call<InboxResponse>('GET', '/api/inbox', user)).body.threads.map(t => t.id);

      const admin = await ids('admin-1');
      const nadia = await ids('senior-1'); // owns mb-nadia, reads projects@
      const ayra = await ids('pm-1'); // reads projects@ only
      const erika = await ids('prod-1'); // reads the internal ops@ mailbox only

      // Admins read their own and shared mailboxes they were given, not other people's mail.
      assert.deepEqual(admin.sort(), [
        'thread-1',
        'thread-10',
        'thread-2',
        'thread-3',
        'thread-4',
        'thread-6',
        'thread-8',
        'thread-9',
      ]);
      assert.ok(nadia.includes('thread-5') && !nadia.includes('thread-7'));
      assert.ok(ayra.includes('thread-4') && !ayra.includes('thread-5'));
      assert.ok(
        erika.includes('thread-1') && erika.includes('thread-7') && !erika.includes('thread-4'),
      );

      // Folders come from your own copies: Ayra (projects@ reader) sees Spam/Sent labels;
      // Erika sees the linked conversation under its project but with no labels of her own.
      const labelsOf = async (user: string, id: string) =>
        (await call<InboxResponse>('GET', '/api/inbox', user)).body.threads.find(t => t.id === id)
          ?.labels;
      assert.deepEqual(await labelsOf('pm-1', 'thread-8'), ['SPAM']);
      assert.deepEqual(await labelsOf('pm-1', 'thread-10'), ['SENT']);
      assert.deepEqual(await labelsOf('prod-1', 'thread-10'), []);

      // Hidden conversations look exactly like missing ones.
      const hidden = await call<ErrorResponse>('GET', '/api/inbox/threads/thread-5', 'pm-1');
      assert.equal(hidden.status, 404);
    });

    test('linking shares a conversation; reading clears unread', async () => {
      await call('POST', '/api/demo/reset');
      const linked = await call<ThreadResponse>(
        'POST',
        '/api/inbox/threads/thread-4/link',
        'pm-1',
        {
          projectId: 'project-5',
        },
      );
      assert.equal(linked.status, 200);
      assert.equal(linked.body.thread.projectId, 'project-5');
      assert.equal(linked.body.thread.clientId, 'client-5');
      assert.equal(linked.body.thread.linkSource, 'manual');
      // Production can now see it.
      const seen = await call<ThreadResponse>('GET', '/api/inbox/threads/thread-4', 'prod-1');
      assert.equal(seen.status, 200);

      await call('POST', '/api/inbox/threads/thread-4/read', 'prod-1');
      const inbox = await call<InboxResponse>('GET', '/api/inbox', 'pm-1');
      assert.equal(inbox.body.threads.find(t => t.id === 'thread-4')?.unread, false);

      const missing = await call<ErrorResponse>(
        'POST',
        '/api/inbox/threads/thread-4/link',
        'pm-1',
        {
          projectId: 'nope',
        },
      );
      assert.equal(missing.status, 400);
      await call('POST', '/api/demo/reset');
    });

    test('reply keeps the thread, cleans the HTML and respects send permissions', async () => {
      await call('POST', '/api/demo/reset');
      const reply = await call<ThreadResponse>(
        'POST',
        '/api/inbox/threads/thread-1/reply',
        'pm-1',
        {
          mailboxId: 'mb-projects',
          html: '<p onclick="steal()">Thursday <b>works</b><script>alert(1)</script></p>',
        },
      );
      assert.equal(reply.status, 201);
      const sent = reply.body.messages[reply.body.messages.length - 1];
      assert.equal(sent.subject, 'Re: Campaign delivery update');
      assert.deepEqual(
        sent.to.map(a => a.email),
        ['taylor@paramountlimo.example'],
      );
      assert.equal(sent.sentById, 'pm-1');
      assert.equal(sent.html, '<p>Thursday <b>works</b></p>');

      // Extra Cc and a Bcc on a reply; an invalid Bcc is refused.
      const copied = await call<ThreadResponse>(
        'POST',
        '/api/inbox/threads/thread-1/reply',
        'pm-1',
        {
          mailboxId: 'mb-projects',
          html: '<p>Copying the team</p>',
          cc: ['nadia@dabaran.example', 'taylor@paramountlimo.example'],
          bcc: ['alex@dabaran.example'],
        },
      );
      const copy = copied.body.messages[copied.body.messages.length - 1];
      assert.deepEqual(
        copy.cc.map(a => a.email),
        ['nadia@dabaran.example'],
      );
      assert.deepEqual(
        copy.bcc.map(a => a.email),
        ['alex@dabaran.example'],
      );
      const badBcc = await call<ErrorResponse>('POST', '/api/inbox/compose', 'pm-1', {
        mailboxId: 'mb-projects',
        to: ['a@client.example'],
        bcc: ['not-an-email'],
        subject: 'Hi',
        html: '<p>Hi</p>',
      });
      assert.equal(badBcc.status, 400);
      assert.match(badBcc.body.error, /not a valid email/);

      // Ayra can't send from Nadia's personal mailbox.
      const denied = await call<ErrorResponse>(
        'POST',
        '/api/inbox/threads/thread-1/reply',
        'pm-1',
        {
          mailboxId: 'mb-nadia',
          html: '<p>Hi</p>',
        },
      );
      assert.equal(denied.status, 400);
      assert.match(denied.body.error, /permission/);

      // Kinetic Flow mailboxes can write to clients too.
      const kineticFlow = await call('POST', '/api/inbox/compose', 'prod-1', {
        mailboxId: 'mb-ops',
        to: ['taylor@paramountlimo.example'],
        subject: 'Hello',
        html: '<p>Hi</p>',
      });
      assert.ok(kineticFlow.status < 400, `compose from mb-ops answered ${kineticFlow.status}`);
      await call('POST', '/api/demo/reset');
    });

    test('attachments: names kept in demo, size limit enforced, demo files have no content', async () => {
      await call('POST', '/api/demo/reset');
      const file = {
        filename: 'brief.pdf',
        mimeType: 'application/pdf',
        data: Buffer.from('%PDF').toString('base64'),
      };
      const sent = await call<ThreadResponse>('POST', '/api/inbox/threads/thread-1/reply', 'pm-1', {
        mailboxId: 'mb-projects',
        html: '<p>Attached</p>',
        attachments: [file],
      });
      assert.equal(sent.status, 201);
      const last = sent.body.messages[sent.body.messages.length - 1];
      assert.deepEqual(
        last.attachments.map(a => [a.filename, a.sizeBytes]),
        [['brief.pdf', 4]],
      );

      const big = { ...file, data: Buffer.alloc(3 * 1024 * 1024 + 1).toString('base64') };
      const tooBig = await call<ErrorResponse>(
        'POST',
        '/api/inbox/threads/thread-1/reply',
        'pm-1',
        {
          mailboxId: 'mb-projects',
          html: '<p>Big</p>',
          attachments: [big],
        },
      );
      assert.equal(tooBig.status, 400);
      assert.match(tooBig.body.error, /3 MB/);

      const download = await call<ErrorResponse>('GET', '/api/inbox/attachments/att-1', 'pm-1');
      assert.equal(download.status, 404);
      assert.match(download.body.error, /demo mode/);
      // Not readable → looks missing.
      assert.equal((await call('GET', '/api/inbox/attachments/att-1', 'prod-9')).status, 401);
      await call('POST', '/api/demo/reset');
    });

    test('actions: archive, trash/restore, spam, star, unread; only on your own mail', async () => {
      await call('POST', '/api/demo/reset');
      const act = (action: string, user = 'pm-1', id = 'thread-4') =>
        call<ThreadResponse & ErrorResponse>('POST', `/api/inbox/threads/${id}/action`, user, {
          action,
        });
      const labels = async (action: string) => (await act(action)).body.thread.labels.sort();
      assert.deepEqual(await labels('archive'), []);
      assert.deepEqual(await labels('inbox'), ['INBOX']);
      assert.deepEqual(await labels('trash'), ['TRASH']);
      assert.deepEqual(await labels('untrash'), ['INBOX']);
      assert.deepEqual(await labels('spam'), ['SPAM']);
      assert.deepEqual(await labels('not_spam'), ['INBOX']);
      assert.deepEqual(await labels('star'), ['INBOX', 'STARRED']);
      assert.deepEqual(await labels('unstar'), ['INBOX']);
      await call('POST', '/api/inbox/threads/thread-4/read', 'pm-1');
      assert.equal((await act('unread')).body.thread.unread, true);

      // Erika can read the linked thread-10, but it isn't in her mailbox.
      const refused = await act('trash', 'prod-1', 'thread-10');
      assert.equal(refused.status, 400);
      assert.match(refused.body.error, /isn't in your mailbox/);
      assert.equal((await act('explode')).status, 400);
      await call('POST', '/api/demo/reset');
    });

    test('assign a conversation: notified, and they can read it until it is taken back', async () => {
      await call('POST', '/api/demo/reset');
      const inbox = await call<InboxResponse>('GET', '/api/inbox', 'pm-1');
      assert.equal(inbox.body.tags.length, 5);
      const t1 = inbox.body.threads.find(t => t.id === 'thread-1');
      assert.equal(t1?.assignedTo, 'pm-1');
      assert.deepEqual(t1?.tagIds, ['tag-reply']);

      // thread-5 is in Nadia's (senior-1) mailbox and not linked: pm-1 can't read it yet.
      assert.equal((await call('GET', '/api/inbox/threads/thread-5', 'pm-1')).status, 404);
      assert.equal(
        (await call('POST', '/api/inbox/threads/thread-5/assign', 'pm-1', { memberId: 'pm-1' }))
          .status,
        404,
      );
      const given = await call<ThreadResponse>(
        'POST',
        '/api/inbox/threads/thread-5/assign',
        'senior-1',
        { memberId: 'pm-1' },
      );
      assert.equal(given.status, 200);
      assert.equal(given.body.thread.assignedTo, 'pm-1');
      assert.equal(given.body.thread.assignedBy, 'senior-1');
      const ws = await call<WorkspaceResponse>('GET', '/api/workspace', 'pm-1');
      const notice = ws.body.state.notices.find(n => n.type === 'email_assigned');
      assert.equal(notice?.targetId, 'thread-5');
      assert.match(notice?.message ?? '', /assigned you/);
      assert.equal((await call('GET', '/api/inbox/threads/thread-5', 'pm-1')).status, 200);
      const mine = await call<InboxResponse>('GET', '/api/inbox', 'pm-1');
      assert.ok(mine.body.threads.some(t => t.id === 'thread-5' && !t.mine));

      assert.equal(
        (await call('POST', '/api/inbox/threads/thread-5/assign', 'senior-1', {})).status,
        400,
      );
      assert.equal(
        (
          await call('POST', '/api/inbox/threads/thread-5/assign', 'senior-1', {
            memberId: 'ghost',
          })
        ).status,
        400,
      );
      await call('POST', '/api/inbox/threads/thread-5/assign', 'senior-1', { memberId: null });
      assert.equal((await call('GET', '/api/inbox/threads/thread-5', 'pm-1')).status, 404);
      await call('POST', '/api/demo/reset');
    });

    test('tags: shared, anyone can add new ones, only the maker or an Admin deletes', async () => {
      await call('POST', '/api/demo/reset');
      const tagged = await call<ThreadResponse>(
        'POST',
        '/api/inbox/threads/thread-3/tags',
        'pm-1',
        {
          tagId: 'tag-urgent',
          on: true,
        },
      );
      assert.deepEqual(tagged.body.thread.tagIds, ['tag-urgent']);
      const seen = await call<ThreadResponse>('GET', '/api/inbox/threads/thread-3', 'prod-1');
      assert.deepEqual(seen.body.thread.tagIds, ['tag-urgent'], 'everyone sees the same tags');
      assert.equal(
        (
          await call('POST', '/api/inbox/threads/thread-3/tags', 'pm-1', {
            tagId: 'nope',
            on: true,
          })
        ).status,
        400,
      );
      assert.equal(
        (await call('POST', '/api/inbox/threads/thread-3/tags', 'pm-1', { tagId: 'tag-urgent' }))
          .status,
        400,
      );

      const made = await call<CreateTagResponse>('POST', '/api/inbox/tags', 'pm-1', {
        name: ' Design ',
        color: 'pink',
      });
      assert.equal(made.status, 201);
      assert.equal(made.body.tag.name, 'Design');
      const same = await call<CreateTagResponse>('POST', '/api/inbox/tags', 'pm-2', {
        name: 'design',
        color: 'blue',
      });
      assert.equal(same.body.tag.id, made.body.tag.id);
      assert.equal(
        (await call('POST', '/api/inbox/tags', 'pm-1', { name: 'X', color: 'neon' })).status,
        400,
      );
      await call('POST', '/api/inbox/threads/thread-3/tags', 'pm-1', {
        tagId: made.body.tag.id,
        on: true,
      });
      assert.equal(
        (await call('DELETE', `/api/inbox/tags/${made.body.tag.id}`, 'pm-2')).status,
        400,
      );
      assert.equal(
        (await call('DELETE', `/api/inbox/tags/${made.body.tag.id}`, 'pm-1')).status,
        200,
      );
      const after = await call<ThreadResponse>('GET', '/api/inbox/threads/thread-3', 'pm-1');
      assert.deepEqual(after.body.thread.tagIds, ['tag-urgent']);
      assert.equal(
        (await call('DELETE', '/api/inbox/tags/tag-urgent', 'pm-1')).status,
        400,
        'starting tags: Admins only',
      );
      assert.equal((await call('DELETE', '/api/inbox/tags/tag-urgent', 'admin-1')).status, 200);
      await call('POST', '/api/demo/reset');
    });

    test("a project's emails: every linked conversation, for everyone", async () => {
      await call('POST', '/api/demo/reset');
      const { status, body } = await call<InboxResponse>(
        'GET',
        '/api/projects/project-1/emails',
        'prod-1',
      );
      assert.equal(status, 200);
      assert.deepEqual(
        body.threads.map(t => t.id),
        ['thread-1'],
      );
      assert.equal(body.tags.length, 5);
      const none = await call<InboxResponse>('GET', '/api/projects/no-such/emails', 'prod-1');
      assert.deepEqual(none.body.threads, []);
    });

    test('compose starts a linked conversation', async () => {
      await call('POST', '/api/demo/reset');
      const sent = await call<ThreadResponse>('POST', '/api/inbox/compose', 'pm-1', {
        mailboxId: 'mb-projects',
        to: ['client@cedar.example'],
        cc: ['nadia@dabaran.example'],
        subject: 'Kick-off',
        html: '<p>Welcome aboard</p>',
        projectId: 'project-5',
      });
      assert.equal(sent.status, 201);
      assert.equal(sent.body.thread.projectId, 'project-5');
      assert.equal(sent.body.thread.subject, 'Kick-off');
      const inbox = await call<InboxResponse>('GET', '/api/inbox', 'prod-2');
      assert.equal(inbox.body.threads[0].id, sent.body.thread.id);
      await call('POST', '/api/demo/reset');
    });

    test("emails you're on: the whole conversation, even from a colleague's mailbox", async () => {
      await call('POST', '/api/demo/reset');
      // Nadia writes to a client from her own mailbox, copying Erika; not linked to a project.
      const sent = await call<ThreadResponse>('POST', '/api/inbox/compose', 'senior-1', {
        mailboxId: 'mb-nadia',
        to: ['client@cedar.example'],
        cc: ['erika@dabaran.example'],
        subject: 'Private quote',
        html: '<p>Numbers attached</p>',
      });
      assert.equal(sent.status, 201);
      const id = sent.body.thread.id;
      const erika = await call<InboxResponse>('GET', '/api/inbox', 'prod-1');
      const row = erika.body.threads.find(t => t.id === id);
      assert.equal(row?.involved, true);
      assert.equal(row?.mine, false);
      assert.equal((await call('GET', `/api/inbox/threads/${id}`, 'prod-1')).status, 200);
      // Taylor isn't on it, so it stays private.
      const taylor = await call<InboxResponse>('GET', '/api/inbox', 'prod-2');
      assert.ok(!taylor.body.threads.some(t => t.id === id));
      assert.equal((await call('GET', `/api/inbox/threads/${id}`, 'prod-2')).status, 404);
      await call('POST', '/api/demo/reset');
    });

    test('received HTML keeps its layout but loses anything that can run', () => {
      const clean = sanitizeReceivedHtml(
        `<style>p{color:red}</style><table style="width:100%"><tr><td bgcolor="#eee">Hi</td></tr></table>
<img src="https://x.example/a.png" onerror="steal()"><img src="javascript:alert(1)">
<a href="javascript:alert(1)">bad</a><a href="https://ok.example">ok</a>
<iframe src="https://evil.example"></iframe><form action="https://evil.example"><input></form><script>alert(1)</script>`,
      );
      assert.match(clean, /<style>p\{color:red\}<\/style>/);
      assert.match(clean, /<td bgcolor="#eee">Hi<\/td>/);
      assert.match(clean, /<img src="https:\/\/x.example\/a.png" \/>/);
      assert.match(
        clean,
        /<a href="https:\/\/ok.example" target="_blank" rel="noopener noreferrer">ok<\/a>/,
      );
      assert.doesNotMatch(clean, /onerror|javascript:|<iframe|<form|<input|<script/i);
      assert.equal(sanitizeComposedHtml('<h1 style="x">Big</h1><u>u</u>'), 'Big<u>u</u>');
    });
  });

  test('editing projects: open to everyone; only managers hand it to another PM', async () => {
    await call('POST', '/api/demo/reset');
    const patch = (user: string, body: unknown, id = 'project-1') =>
      call<CreateProjectResponse & ErrorResponse>('PATCH', `/api/projects/${id}`, user, body);
    const ok = await patch('pm-1', { status: 'on_hold', dueDate: '2027-01-31', budgetUsd: null });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.project.status, 'on_hold');
    assert.equal(ok.body.project.budgetUsd, null);
    const byProduction = await patch('prod-1', { name: 'PPC Campaign 2027' });
    assert.equal(byProduction.status, 200);
    assert.equal(byProduction.body.project.updatedBy, 'prod-1');
    assert.equal((await patch('pm-1', { pmId: 'pm-2' })).status, 403);
    assert.equal((await patch('pm-1', {})).status, 400);
    assert.equal((await patch('pm-1', { budgetUsd: 'lots' })).status, 400);
    assert.equal((await patch('pm-1', { plannedStart: '2027-03-01' })).status, 400);
    assert.equal((await patch('pm-1', { name: 'X' }, 'nope')).status, 404);
    const moved = await patch('senior-1', { pmId: 'pm-2' });
    assert.equal(moved.body.project.pmId, 'pm-2');
    const ws = await call<WorkspaceResponse>('GET', '/api/workspace', 'pm-2');
    assert.ok(
      ws.body.state.notices.some(n => n.type === 'project_assigned' && n.targetId === 'project-1'),
    );
    const audit = await call<AuditResponse>('GET', '/api/admin/audit', 'admin-1');
    assert.equal(audit.body.entries[0].action, 'pm_reassigned');
    await call('POST', '/api/demo/reset');
  });

  test('editing tasks: anyone, including handing your own task to someone else', async () => {
    await call('POST', '/api/demo/reset');
    const patch = (user: string, body: unknown) =>
      call<CreateTaskResponse & ErrorResponse>('PATCH', '/api/tasks/task-1', user, body);
    const ok = await patch('prod-1', { dueDate: '2026-12-20', priority: 'high' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.task.dueDate, '2026-12-20');
    let ws = await call<WorkspaceResponse>('GET', '/api/workspace', 'prod-1');
    assert.match(
      ws.body.state.activities.find(a => a.taskId === 'task-1' && a.type === 'edited')?.message ??
        '',
      /^Moved the due date to 20 Dec 2026, set the priority to High\.$/,
    );
    // Erika hands her own task to Taylor.
    assert.equal((await patch('prod-1', { assigneeId: 'prod-2' })).status, 200);
    ws = await call<WorkspaceResponse>('GET', '/api/workspace', 'prod-2');
    assert.ok(
      ws.body.state.notices.some(n => n.type === 'task_assigned' && n.targetId === 'task-1'),
    );
    // Someone else moves it back: Taylor is told it was given away.
    assert.equal((await patch('pm-2', { assigneeId: 'prod-1' })).status, 200);
    ws = await call<WorkspaceResponse>('GET', '/api/workspace', 'prod-2');
    assert.ok(ws.body.state.notices.some(n => n.title === 'Task reassigned'));
    assert.equal((await patch('pm-1', { title: '  ' })).status, 400);
    assert.equal((await patch('pm-1', { priority: 'whenever' })).status, 400);
    await call('POST', '/api/demo/reset');
  });

  test('editing clients: anyone, recorded as last edited by them', async () => {
    await call('POST', '/api/demo/reset');
    const patch = (user: string, body: unknown) =>
      call<CreateClientResponse & ErrorResponse>('PATCH', '/api/clients/client-1', user, body);
    const byProduction = await patch('prod-1', { brandName: 'Paramount Limousine' });
    assert.equal(byProduction.status, 200);
    assert.equal(byProduction.body.client.updatedBy, 'prod-1');
    const ok = await patch('senior-1', { brandName: 'Paramount' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.client.brandName, 'Paramount');
    assert.equal((await patch('senior-1', { legalName: '' })).status, 400);
    const made = await call<CreateClientResponse>('POST', '/api/clients', 'prod-1', {
      legalName: 'Beta LLC',
    });
    assert.equal(
      (await call('PATCH', `/api/clients/${made.body.client.id}`, 'prod-1', { summary: 'New' }))
        .status,
      200,
    );
    await call('POST', '/api/demo/reset');
  });

  test("Admins can keep a person's Gmail out of the CRM", async () => {
    await call('POST', '/api/demo/reset');
    const body = { email: 'Nadia@Dabaran.example', on: false };
    assert.equal((await call('PUT', '/api/admin/mail-import', 'pm-1', body)).status, 403);
    assert.equal(
      (await call('PUT', '/api/admin/mail-import', 'admin-1', { email: 'x@y.com' })).status,
      400,
    );
    assert.equal((await call('PUT', '/api/admin/mail-import', 'admin-1', body)).status, 200);
    const people = await call<PeopleResponse>('GET', '/api/admin/people', 'admin-1');
    const nadia = people.body.people.find(p => p.email === 'nadia@dabaran.example');
    assert.equal(nadia?.mailImport, false);
    assert.ok(people.body.people.filter(p => p.id !== nadia?.id).every(p => p.mailImport));
    const audit = await call<AuditResponse>('GET', '/api/admin/audit', 'admin-1');
    assert.equal(audit.body.entries[0].action, 'mail_import_off');
    assert.equal(audit.body.entries[0].target, 'Nadia Khan');
    await call('PUT', '/api/admin/mail-import', 'admin-1', { ...body, on: true });
    const again = await call<PeopleResponse>('GET', '/api/admin/people', 'admin-1');
    assert.ok(again.body.people.every(p => p.mailImport));
    await call('POST', '/api/demo/reset');
  });

  test('linked accounts: suggested by Employee ID, linked once by an Admin, unlinked', async () => {
    await call('POST', '/api/demo/reset');
    const before = await call<PeopleResponse>('GET', '/api/admin/people', 'admin-1');
    const suggestion = before.body.linkSuggestions.find(s => s.employeeId === 'DAB-002');
    assert.equal(suggestion?.suggestedMain, 'nadia@dabaran.example');
    assert.deepEqual(suggestion?.accounts.map(a => a.email).sort(), [
      'nadia@dabaran.example',
      'nadia@kinetic-flow.example',
    ]);

    const link = { mainEmail: 'nadia@dabaran.example', linkedEmail: 'nadia@kinetic-flow.example' };
    assert.equal((await call('POST', '/api/admin/account-links', 'pm-1', link)).status, 403);
    // Different Employee IDs are never linked.
    const wrong = await call<ErrorResponse>('POST', '/api/admin/account-links', 'admin-1', {
      mainEmail: 'alex@dabaran.example',
      linkedEmail: 'nadia@kinetic-flow.example',
    });
    assert.equal(wrong.status, 400);
    assert.match(wrong.body.error, /same Employee ID/);
    assert.equal((await call('POST', '/api/admin/account-links', 'admin-1', link)).status, 200);

    const after = await call<PeopleResponse>('GET', '/api/admin/people', 'admin-1');
    assert.equal(after.body.linkSuggestions.length, 0);
    const nadia = after.body.people.find(p => p.email === 'nadia@dabaran.example');
    assert.deepEqual(nadia?.linkedAccounts, ['nadia@kinetic-flow.example']);
    // The linked account is part of Nadia's row, not a person of its own.
    assert.ok(!after.body.people.some(p => p.email === 'nadia@kinetic-flow.example'));
    const audit = await call<AuditResponse>('GET', '/api/admin/audit', 'admin-1');
    assert.equal(audit.body.entries[0].action, 'accounts_linked');

    const unlinked = await call(
      'DELETE',
      '/api/admin/account-links/nadia%40kinetic-flow.example',
      'admin-1',
    );
    assert.equal(unlinked.status, 200);
    const again = await call<PeopleResponse>('GET', '/api/admin/people', 'admin-1');
    assert.equal(again.body.linkSuggestions.length, 1);
    await call('POST', '/api/demo/reset');
  });

  test('linked account sign-in: nothing to switch in demo mode', async () => {
    const res = await call<{ switchTo: unknown }>('POST', '/api/session/linked-account', 'pm-1');
    assert.equal(res.status, 200);
    assert.equal(res.body.switchTo, null);
  });

  test('shared mailbox access: Admins choose who can read or send; recorded', async () => {
    await call('POST', '/api/demo/reset');
    const list = await call<MailboxesResponse>('GET', '/api/admin/mailboxes', 'admin-1');
    const ops = list.body.mailboxes.find(m => m.id === 'mb-ops');
    assert.equal(ops?.kind, 'shared');
    assert.equal((await call('GET', '/api/admin/mailboxes/mb-ops/access', 'pm-1')).status, 403);
    // Personal mailboxes stay their owner's.
    const personal = await call('PUT', '/api/admin/mailboxes/mb-nadia/access', 'admin-1', {
      memberId: 'pm-1',
      access: 'read',
    });
    assert.equal(personal.status, 400);

    // Ayra can't see the Ops conversation until she's given the mailbox.
    const ayraSees = async () =>
      (await call<InboxResponse>('GET', '/api/inbox', 'pm-1')).body.threads.some(
        t => t.id === 'thread-7',
      );
    assert.equal(await ayraSees(), false);
    const given = await call<MailboxAccessResponse>(
      'PUT',
      '/api/admin/mailboxes/mb-ops/access',
      'admin-1',
      { memberId: 'pm-1', access: 'send' },
    );
    assert.equal(given.status, 200);
    assert.equal(given.body.people.find(p => p.memberId === 'pm-1')?.access, 'send');
    assert.equal(await ayraSees(), true);
    const inbox = await call<InboxResponse>('GET', '/api/inbox', 'pm-1');
    assert.equal(inbox.body.mailboxes.find(m => m.id === 'mb-ops')?.canSend, true);
    const audit = await call<AuditResponse>('GET', '/api/admin/audit', 'admin-1');
    assert.equal(audit.body.entries[0].action, 'mailbox_access_changed');
    assert.match(audit.body.entries[0].detail, /no access → can read and send/);

    await call('PUT', '/api/admin/mailboxes/mb-ops/access', 'admin-1', {
      memberId: 'pm-1',
      access: 'none',
    });
    assert.equal(await ayraSees(), false);

    // Removing the shared address takes its unlinked conversations out of the CRM.
    assert.equal((await call('DELETE', '/api/admin/mailboxes/mb-ops', 'admin-1')).status, 200);
    const after = await call<MailboxesResponse>('GET', '/api/admin/mailboxes', 'admin-1');
    assert.ok(!after.body.mailboxes.some(m => m.id === 'mb-ops'));
    assert.equal((await call('GET', '/api/inbox/threads/thread-7', 'prod-1')).status, 404);
    await call('POST', '/api/demo/reset');
  });

  test('email alerts: each person turns their own on or off', async () => {
    await call('POST', '/api/demo/reset');
    assert.equal((await call('PUT', '/api/me/email-alerts', 'pm-1', {})).status, 400);
    const off = await call<{ emailAlerts: boolean }>('PUT', '/api/me/email-alerts', 'pm-1', {
      emailAlerts: false,
    });
    assert.equal(off.status, 200);
    assert.equal(off.body.emailAlerts, false);
    const ws = await call<WorkspaceResponse>('GET', '/api/workspace', 'pm-1');
    assert.equal(ws.body.state.members.find(m => m.id === 'pm-1')?.emailAlerts, false);
    assert.notEqual(ws.body.state.members.find(m => m.id === 'pm-2')?.emailAlerts, false);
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
