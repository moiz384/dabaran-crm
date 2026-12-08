/** Google directory → CRM roles. Run with: npm test -w @dabaran/backend */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchGroupMembers,
  planDirectorySync,
  toDirectoryRows,
  type ProfileNow,
} from '../src/google/directory';

const groups = {
  admin: new Set(['web@dabaran.com']),
  senior_pm: new Set(['nadia@dabaran.com']),
  pm: new Set(['ayra@dabaran.com', 'nadia@dabaran.com']),
  production: null, // group not created yet
};
const users = [
  { id: '1', primaryEmail: 'Web@dabaran.com', name: { fullName: 'Web Team' } },
  {
    id: '2',
    primaryEmail: 'nadia@dabaran.com',
    name: { fullName: 'Nadia Khan' },
    organizations: [
      { title: 'Old', department: 'X' },
      { title: 'Senior PM', department: 'management', primary: true },
    ],
    externalIds: [{ type: 'organization', value: 'E-17' }],
  },
  { id: '3', primaryEmail: 'ayra@dabaran.com', name: { fullName: 'Ayra' }, suspended: true },
  { id: '4', primaryEmail: 'projects@dabaran.com' },
  { id: '5', primaryEmail: 'new@dabaran.com', name: { fullName: 'New Person' } },
];

test('rows: highest group wins, primary organisation, employee ID, suspended', () => {
  const rows = toDirectoryRows(users, groups);
  const by = Object.fromEntries(rows.map(r => [r.email, r]));
  assert.equal(by['web@dabaran.com'].crm_role, 'admin');
  assert.equal(by['nadia@dabaran.com'].crm_role, 'senior_pm');
  assert.equal(by['nadia@dabaran.com'].job_title, 'Senior PM');
  assert.equal(by['nadia@dabaran.com'].department, 'management');
  assert.equal(by['nadia@dabaran.com'].employee_id, 'E-17');
  assert.equal(by['ayra@dabaran.com'].suspended, true);
  assert.equal(by['projects@dabaran.com'].crm_role, null);
  assert.equal(by['projects@dabaran.com'].full_name, 'projects@dabaran.com');
});

test('plan: lists only real changes, removals and missing groups', () => {
  const rows = toDirectoryRows(users, groups);
  const profiles: ProfileNow[] = [
    {
      email: 'web@dabaran.com',
      display_name: 'Web',
      role: 'admin',
      is_active: true,
      job_title: null,
      department: null,
    },
    {
      email: 'nadia@dabaran.com',
      display_name: 'Nadia',
      role: 'pm',
      is_active: true,
      job_title: null,
      department: null,
    },
    {
      email: 'ayra@dabaran.com',
      display_name: 'Ayra',
      role: 'pm',
      is_active: true,
      job_title: null,
      department: 'SEO',
    },
  ];
  const plan = planDirectorySync({
    domain: 'dabaran.com',
    rows,
    groups,
    currentDirectoryEmails: ['gone@dabaran.com', 'web@dabaran.com'],
    profiles,
  });
  const by = Object.fromEntries(plan.changes.map(c => [c.email, c]));
  assert.equal(by['web@dabaran.com'], undefined, 'unchanged people are not listed');
  assert.deepEqual(by['nadia@dabaran.com'].after, { role: 'senior_pm', active: true });
  assert.deepEqual(by['nadia@dabaran.com'].details, [
    'Job title: – → Senior PM',
    'Department: – → Management',
  ]);
  assert.deepEqual(by['ayra@dabaran.com'].after, { role: 'pm', active: false });
  assert.equal(by['new@dabaran.com'], undefined, 'in no group and not signed in: nothing to show');
  assert.equal(by['projects@dabaran.com'], undefined);
  assert.deepEqual(plan.removed, ['gone@dabaran.com']);
  assert.deepEqual(plan.missingGroups, ['crm-production@dabaran.com']);
  assert.deepEqual(plan.roles, { admin: 1, senior_pm: 1, pm: 0, production: 0 });
  assert.equal(plan.noRole, 2);
  assert.deepEqual(
    plan.withoutRole.map(p => p.email),
    ['new@dabaran.com', 'projects@dabaran.com'],
  );
  assert.equal(plan.suspended, 1);
});

test('group members: pages, nested members, missing group', async () => {
  const pages = [
    {
      members: [
        { email: 'A@dabaran.com', type: 'USER', status: 'ACTIVE' },
        { email: 'team@dabaran.com', type: 'GROUP' },
      ],
      nextPageToken: 'p2',
    },
    {
      members: [
        { email: 'b@dabaran.com', type: 'USER', status: 'SUSPENDED' },
        { email: 'c@dabaran.com', type: 'USER' },
      ],
    },
  ];
  const urls: string[] = [];
  const fetchImpl = (async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify(pages[urls.length - 1]), { status: 200 });
  }) as typeof fetch;
  const members = await fetchGroupMembers('t', 'crm-pms@dabaran.com', fetchImpl);
  assert.deepEqual([...(members ?? [])], ['a@dabaran.com', 'c@dabaran.com']);
  assert.match(urls[0], /includeDerivedMembership=true/);
  assert.match(urls[1], /pageToken=p2/);

  const missing = (async () => new Response('{}', { status: 404 })) as typeof fetch;
  assert.equal(await fetchGroupMembers('t', 'crm-pms@dabaran.com', missing), null);
});
