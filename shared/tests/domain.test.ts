// Business-rule tests. Run with: npm test -w @dabaran/shared
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../src/index';
const fixture = () => ({
  members: [
    { id: 's', name: 'Senior', role: 'senior_pm' },
    { id: 's2', name: 'Senior Two', role: 'senior_pm' },
    { id: 'p', name: 'Production', role: 'production' },
    { id: 'm', name: 'Manager', role: 'pm' },
    { id: 'a', name: 'Admin', role: 'admin' },
  ],
  clients: [{ id: 'c', legalName: 'Acme', brandName: 'Acme', summary: '' }],
  projects: [],
  tasks: [],
  activities: [],
  notices: [],
  payments: [],
});
test('every role creates projects; production PM choice is ignored and seniors notified', () => {
  for (const role of ['s', 's2', 'p', 'm', 'a']) {
    const result = d.createProject(fixture(), role, {
      name: 'Website',
      clientId: 'c',
      category: 'Development',
      pmId: 'm',
      budgetUsd: null,
    });
    assert.equal(result.project.pmId, role === 'p' ? null : 'm');
    if (role === 'p')
      assert.equal(result.state.notices.filter(n => n.type === 'project_unassigned').length, 2);
  }
});
test('Senior PM assignment resolves all outstanding notifications; second reviewer sees the prior assignment', () => {
  let state = d.createProject(fixture(), 'p', {
    name: 'Website',
    clientId: 'c',
    category: 'Development',
  }).state;
  const project = state.projects[0];
  const first = d.assignPendingPM(state, 's', project.id, 'm');
  assert.equal(first.status, 'assigned');
  assert.equal(
    first.state.notices.filter(n => n.type === 'project_unassigned' && !n.resolvedAt).length,
    0,
  );
  const second = d.assignPendingPM(first.state, 's2', project.id, 'm');
  assert.equal(second.status, 'already_assigned');
  assert.equal(second.assignedBy?.name, 'Senior');
  assert.equal(second.assignedTo?.name, 'Manager');
});
test('production cannot resolve assignment', () => {
  let state = d.createProject(fixture(), 'p', {
    name: 'Website',
    clientId: 'c',
    category: 'Development',
  }).state;
  assert.throws(
    () => d.assignPendingPM(state, 'p', state.projects[0].id, 'm'),
    /Only Admin or Senior/,
  );
});
test('tasks record requester and purpose, report duplicates, and track real starts', () => {
  let state = d.createProject(fixture(), 's', {
    name: 'Website',
    clientId: 'c',
    category: 'Development',
  }).state;
  let first = d.createTask(state, 'p', {
    title: 'Build landing page',
    projectId: state.projects[0].id,
    assigneeId: 'p',
    requestedBy: 'Director',
    purpose: 'Pitch',
  });
  assert.equal(first.task.requestedBy, 'Director');
  assert.equal(first.task.purpose, 'Pitch');
  let second = d.createTask(first.state, 'p', {
    title: 'Build landing page',
    projectId: state.projects[0].id,
    assigneeId: 'p',
  });
  assert.equal(second.duplicates.length, 1);
  state = d.addTaskActivity(first.state, 'p', first.task.id, 'Started on this', 'in_progress');
  assert.ok(state.tasks[0].startedAt);
  assert.equal(state.activities.filter(x => x.taskId === first.task.id).length, 3);
});
test('a status change tells the assignee, creator and PM, not whoever changed it', () => {
  // Senior creates the project with Manager as PM, then a task for Production.
  let state = d.createProject(fixture(), 's', {
    name: 'Website',
    clientId: 'c',
    category: 'Development',
    pmId: 'm',
  }).state;
  const created = d.createTask(state, 's', {
    title: 'Hero banner',
    projectId: state.projects[0].id,
    assigneeId: 'p',
  });
  const updates = (st: typeof state) =>
    st.notices.filter(n => n.type === 'task_updated' && !n.resolvedAt);
  state = d.addTaskActivity(created.state, 'p', created.task.id, '', 'in_progress');
  assert.deepEqual(
    updates(state)
      .map(n => n.recipientId)
      .sort(),
    ['m', 's'],
  );
  assert.equal(
    updates(state)[0].message,
    'Production moved "Hero banner" from To do to In progress.',
  );
  // Completed before anyone read it: the earlier alerts are replaced.
  state = d.addTaskActivity(state, 'p', created.task.id, '', 'completed');
  assert.equal(updates(state).length, 2);
  assert.ok(updates(state).every(n => n.title === 'Task completed'));
  // A comment notifies the others on the task (creator and PM here), not the writer.
  const before = state.notices.length;
  state = d.addTaskActivity(state, 'p', created.task.id, 'Uploaded the files');
  const comments = state.notices.slice(0, state.notices.length - before);
  assert.deepEqual(comments.map(n => n.recipientId).sort(), ['m', 's']);
  assert.ok(comments.every(n => n.type === 'task_comment'));
  assert.equal(comments[0].message, 'Production on "Hero banner": Uploaded the files');
});

test('@mentions: stored with the id, shown as @Name, the person is told', () => {
  const token = d.mentionToken({ id: 'a', name: 'Admin' });
  assert.equal(token, '@[Admin](a)');
  const text = `Can you check this ${token}? cc @[Senior Two](s2) and ${token}`;
  assert.deepEqual(d.mentionedIds(text), ['a', 's2']);
  assert.equal(d.plainMentions(text), 'Can you check this @Admin? cc @Senior Two and @Admin');

  let state = d.createProject(fixture(), 'm', {
    name: 'Website',
    clientId: 'c',
    category: 'Development',
    pmId: 'm',
  }).state;
  const created = d.createTask(state, 's', {
    title: 'Hero banner',
    projectId: state.projects[0].id,
    assigneeId: 'p',
  });
  const before = created.state.notices.length;
  // Production mentions the Admin (not on the task) and the PM (on it): each told once.
  state = d.addTaskActivity(
    created.state,
    'p',
    created.task.id,
    `Blocked on access ${token} @[Manager](m) @[Production](p) @[Ghost](zz)`,
  );
  const sent = state.notices.slice(0, state.notices.length - before);
  const byPerson = Object.fromEntries(sent.map(n => [n.recipientId, n.type]));
  assert.deepEqual(byPerson, { a: 'task_mention', m: 'task_mention', s: 'task_comment' });
  const mention = sent.find(n => n.recipientId === 'a');
  assert.equal(mention?.title, 'Production mentioned you');
  assert.equal(
    mention?.message,
    '"Hero banner": Blocked on access @Admin @Manager @Production @Ghost',
  );
  // Commenting again: Senior, who commented, and everyone on the task hear about the next one.
  state = d.addTaskActivity(state, 's2', created.task.id, 'On it');
  const next = state.notices.filter(n => n.type === 'task_comment' && n.message.includes('On it'));
  assert.deepEqual(next.map(n => n.recipientId).sort(), ['m', 'p', 's']);
});
test('no payment event is processed twice, renewals attach to a project', () => {
  let state = d.createProject(fixture(), 'm', {
    name: 'Email',
    clientId: 'c',
    category: 'Email Marketing',
  }).state;
  const evt = {
    externalId: 'PAY-123',
    clientId: 'c',
    projectId: state.projects[0].id,
    amount: 225,
    currency: 'USD',
    billing: 'recurring',
    occurredAt: new Date().toISOString(),
  };
  const once = d.ingestVerifiedPaidEvent(state, evt),
    twice = d.ingestVerifiedPaidEvent(once.state, evt);
  assert.equal(once.status, 'recorded');
  assert.equal(twice.status, 'duplicate');
  assert.equal(twice.state.payments.length, 1);
  assert.equal(twice.state.projects.length, 1);
});
test('project date and budget validation', () => {
  assert.throws(
    () =>
      d.createProject(fixture(), 'a', { name: 'X', clientId: 'c', category: 'PPC', budgetUsd: -1 }),
    /Invalid budget/,
  );
  assert.throws(
    () =>
      d.createProject(fixture(), 'a', {
        name: 'X',
        clientId: 'c',
        category: 'PPC',
        plannedStart: '2026-12-31',
        dueDate: '2026-11-05',
      }),
    /Due date/,
  );
});
test('clients require a legal name and are added to the front of the list', () => {
  assert.throws(
    () => d.createClient(fixture(), 'p', { legalName: '  ', brandName: 'X', summary: '' }),
    /legal name is required/,
  );
  const result = d.createClient(fixture(), 'p', {
    legalName: 'Beta LLC',
    brandName: 'Beta',
    summary: 'New',
  });
  assert.equal(result.state.clients[0].legalName, 'Beta LLC');
  assert.equal(result.state.clients.length, 2);
});
test('on/off environment flags accept common spellings', () => {
  for (const on of ['true', 'True', ' TRUE ', '"true"', "'true'", '1', 'yes'])
    assert.equal(d.isEnabled(on), true, on);
  for (const off of [undefined, '', 'false', '0', 'no', 'tru', 'live'])
    assert.equal(d.isEnabled(off), false, String(off));
});
test('only Admins manage staff; they cannot change their own role', () => {
  const state = fixture() as d.CRMState;
  const { member } = d.updateMember(state, 'a', 'm', { role: 'senior_pm', department: 'SEO' });
  assert.equal(member.role, 'senior_pm');
  assert.equal(member.department, 'SEO');
  assert.equal(
    d.updateMember(state, 'a', 'a', { department: 'Management' }).member.department,
    'Management',
  );
  assert.equal(d.updateMember(state, 'a', 'm', { department: null }).member.department, undefined);
  assert.throws(() => d.updateMember(state, 'a', 'a', { role: 'pm' }), /own role/);
  assert.throws(() => d.updateMember(state, 's', 'm', { department: 'SEO' }), /Only an Admin/);
  assert.throws(
    () => d.updateMember(state, 'a', 'm', { department: 'Dev Team' as d.StaffDepartment }),
    /Unknown department/,
  );
  assert.throws(() => d.updateMember(state, 'a', 'nobody', { department: 'SEO' }), /not found/);
});
test('people managed by Google Workspace cannot be edited in the CRM', () => {
  const state = fixture() as d.CRMState;
  state.members.find(m => m.id === 'm')!.managedByGoogle = true;
  assert.throws(() => d.updateMember(state, 'a', 'm', { role: 'pm' }), /Google Workspace/);
  assert.throws(() => d.updateMember(state, 'a', 'm', { department: 'SEO' }), /Google Workspace/);
});
test('only company Google Workspace accounts are allowed', () => {
  for (const ok of ['asad@dabaran.com', 'Someone@Kinetic-Flow.com', ' x@dabaran.com '])
    assert.equal(d.isCompanyEmail(ok), true, ok);
  for (const no of [
    'someone@gmail.com',
    'x@dabaran.com.evil.io',
    'x@sub.dabaran.com',
    'dabaran.com',
    '',
    null,
    undefined,
  ])
    assert.equal(d.isCompanyEmail(no), false, String(no));
  assert.equal(d.emailDomain('A@DABARAN.COM'), 'dabaran.com');
});
test('editing a project: open to everyone; only managers hand it to another PM', () => {
  let state = d.createProject(fixture(), 's', {
    name: 'Website',
    clientId: 'c',
    category: 'Development',
    pmId: 'm',
  }).state;
  const id = state.projects[0].id;
  state = d.updateProject(state, 'p', id, { status: 'in_progress', dueDate: '2027-01-31' });
  assert.equal(state.projects[0].status, 'in_progress');
  assert.ok(state.projects[0].startedAt);
  assert.equal(state.projects[0].updatedBy, 'p', 'last edited by Production');
  assert.throws(() => d.updateProject(state, 'm', id, { pmId: 's' }), /Only Admins and Senior PMs/);
  assert.throws(() => d.updateProject(state, 's', id, { pmId: 'p' }), /Invalid project manager/);
  assert.throws(() => d.updateProject(state, 's', id, { name: '  ' }), /name is required/);
  assert.throws(
    () => d.updateProject(state, 's', id, { plannedStart: '2027-02-15' }),
    /Due date must follow/,
  );
  assert.throws(() => d.updateProject(state, 's', id, {}), /Nothing to update/);
});

test('editing a task: anyone, with history; reassigning tells both people', () => {
  let state = d.createProject(fixture(), 's', {
    name: 'Website',
    clientId: 'c',
    category: 'Development',
    pmId: 'm',
  }).state;
  const created = d.createTask(state, 's', {
    title: 'Hero banner',
    projectId: state.projects[0].id,
    assigneeId: 'p',
    dueDate: '2027-01-10',
  });
  const id = created.task.id;
  state = d.updateTask(created.state, 'm', id, { dueDate: '2027-01-15', priority: 'high' });
  assert.equal(
    state.activities.find(a => a.type === 'edited')?.message,
    'Moved the due date to 15 Jan 2027, set the priority to High.',
  );
  assert.equal(state.notices[0].recipientId, 'p');
  assert.equal(state.notices[0].title, 'Due date changed');
  // The assignee hands it on herself: only the new assignee is told.
  let count = state.notices.length;
  state = d.updateTask(state, 'p', id, { assigneeId: 'a' });
  assert.equal(state.notices.length, count + 1);
  assert.equal(state.notices[0].recipientId, 'a');
  assert.equal(state.notices[0].type, 'task_assigned');
  // Someone else moves it: the new and the previous assignee are both told.
  count = state.notices.length;
  state = d.updateTask(state, 's2', id, { assigneeId: 'p' });
  assert.equal(state.notices.length, count + 2);
  const taken = state.notices.find(n => n.title === 'Task reassigned');
  assert.equal(taken?.recipientId, 'a');
  assert.equal(taken?.message, 'Senior Two gave "Hero banner" to Production.');
  state = d.addTaskActivity(state, 'm', id, '', 'in_progress');
  assert.equal(state.tasks.find(t => t.id === id)?.status, 'in_progress');
});

test('editing a client: anyone, recorded as last edited by them', () => {
  const made = d.createClient(fixture(), 'p', {
    legalName: 'Beta LLC',
    brandName: '',
    summary: '',
  });
  let state = d.updateClient(made.state, 'm', made.client.id, { brandName: 'Beta' });
  assert.equal(state.clients[0].brandName, 'Beta');
  assert.equal(state.clients[0].updatedBy, 'm');
  assert.throws(() => d.updateClient(state, 's', made.client.id, { legalName: ' ' }), /required/);
});

test('linked accounts: suggested by matching Employee ID, strongest role as main', () => {
  const acc = (
    email: string,
    employeeId: string | null,
    role: d.Role | null,
    status: d.StaffStatus = 'active',
    suspended = false,
  ) => ({ email, name: email, employeeId, role, status, suspended });
  const candidates = [
    acc('moiz@kinetic-flow.com', 'DAB-001', null, 'deactivated'),
    acc('moiz@dabaran.com', ' dab-001 ', 'admin'),
    acc('sara@dabaran.com', 'DAB-002', 'pm'),
    acc('sara@kinetic-flow.com', 'DAB-002', 'pm', 'not_signed_in'),
    acc('omar@dabaran.com', 'DAB-003', 'pm'),
    acc('omar@kinetic-flow.com', 'DAB-003', 'pm', 'active', true),
    acc('solo@kinetic-flow.com', null, 'production'),
  ];
  const s = d.suggestAccountLinks(candidates, []);
  // Omar's other account is suspended, and accounts without an ID are never matched.
  assert.deepEqual(
    s.map(x => x.suggestedMain),
    ['moiz@dabaran.com', 'sara@dabaran.com'],
  );
  assert.equal(s[0].accounts.length, 2);

  // Once linked, no suggestion; a third account with the same ID is suggested for the main one.
  const linked = [{ linkedEmail: 'moiz@kinetic-flow.com', mainEmail: 'moiz@dabaran.com' }];
  const later = d.suggestAccountLinks(
    [...candidates, acc('moiz@other.com', 'DAB-001', 'senior_pm')],
    linked,
  );
  const moiz = later.find(x => x.employeeId.toLowerCase() === 'dab-001');
  assert.equal(moiz?.suggestedMain, 'moiz@dabaran.com');
  assert.equal(
    d.suggestAccountLinks(candidates, linked).some(x => x.suggestedMain === 'moiz@dabaran.com'),
    false,
  );
});

test('due reminders: company day in Pakistan, and who is reminded when', () => {
  // 20:00 UTC on 15 Dec is already 16 Dec in Pakistan (UTC+5).
  assert.equal(d.companyToday(new Date('2026-12-15T20:00:00Z')), '2026-12-16');
  assert.equal(d.addDays('2026-12-31', 1), '2027-01-01');
  const task = (id: string, dueDate: string | null, status: d.TaskStatus = 'todo') => ({
    id,
    title: id,
    status,
    dueDate,
    assigneeId: 'p',
    projectId: 'proj',
  });
  const plan = d.planDueReminders({
    today: '2026-12-15',
    tasks: [
      task('t1', '2026-12-16'),
      task('t2', '2026-12-15'),
      task('t3', '2026-12-13', 'blocked'),
      task('t4', '2026-12-10'),
      task('t5', null),
      task('t6', '2026-12-14', 'completed'),
      // Handed over for review: no longer late on the assignee's side.
      task('t7', '2026-12-14', 'in_review'),
      task('t8', '2026-12-16', 'qa_approved'),
      // Sent back for changes: still theirs.
      task('t9', '2026-12-15', 'changes_requested'),
    ],
    pmByProject: new Map([['proj', 'm']]),
    names: new Map([['p', 'Production']]),
    active: new Set(['p', 'm']),
    sent: new Set(['t2|due_today|2026-12-15']),
  });
  assert.deepEqual(
    plan.map(r => [r.taskId, r.kind, r.notices.map(n => n.recipientId)]),
    [
      ['t1', 'due_tomorrow', ['p']],
      ['t3', 'overdue', ['p', 'm']],
      ['t9', 'due_today', ['p']],
    ],
  );
});

test('review steps: who reviews, who sends to the client, what Production may set', () => {
  const seo = { pmId: 'm', category: 'SEO' as const };
  const task = { createdBy: 'm', assigneeId: 'p' };
  const exec = { id: 'p', role: 'production' as const, department: 'SEO' };
  const manager = { id: 'm', role: 'pm' as const, department: 'SEO' };
  const srSeo = { id: 's', role: 'senior_pm' as const, department: 'SEO' };
  const srOther = { id: 's2', role: 'senior_pm' as const, department: 'Management' };

  assert.ok(d.isTaskReviewer(manager, task, seo));
  assert.ok(!d.isTaskReviewer(exec, task, seo)); // never your own work
  assert.ok(!d.isTaskReviewer(srSeo, task, seo)); // the PM reviews when there is one
  assert.ok(
    d.isTaskReviewer(srSeo, { createdBy: 'x', assigneeId: 'p' }, { pmId: null, category: 'SEO' }),
  );
  assert.ok(d.sendsToClient(srSeo, seo));
  assert.ok(!d.sendsToClient(srOther, seo));

  assert.ok(d.canSetTaskStatus('production', 'SEO', 'in_review'));
  assert.ok(!d.canSetTaskStatus('production', 'SEO', 'qa_approved'));
  assert.ok(!d.canSetTaskStatus('production', 'SEO', 'completed'));
  assert.ok(d.canSetTaskStatus('production', 'PPC', 'completed'));
  assert.ok(d.canSetTaskStatus('pm', 'SEO', 'qa_approved'));

  assert.equal(
    d.taskTypeLabel({ taskType: 'link_building', taskSubtype: 'guest_post' }),
    'Link building · Guest post',
  );
  assert.equal(d.taskTypeLabel({ taskType: null }), '');
  assert.equal(d.dueState('2020-01-01', 'in_review'), 'on_track');
  assert.equal(d.dueState('2020-01-01', 'changes_requested'), 'overdue');
});
