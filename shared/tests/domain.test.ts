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
  // A comment alone doesn't notify anyone.
  const before = state.notices.length;
  state = d.addTaskActivity(state, 'p', created.task.id, 'Uploaded the files');
  assert.equal(state.notices.length, before);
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
