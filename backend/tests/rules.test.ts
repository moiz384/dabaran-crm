/** "Analyse email" without AI: the rules, on realistic client emails. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EmailMessage, ThreadSummary } from '@dabaran/shared';
import { analyseWithRules, findBudget, findDate, stripQuoted } from '../src/ai/emailRules';
import { seedCRM } from '../src/data/seed';

const state = seedCRM();
const SENT = '2026-12-10T10:00:00Z'; // a Thursday
const thread = (over: Partial<ThreadSummary> = {}): ThreadSummary => ({
  id: 't',
  subject: 'New project inquiry',
  snippet: '',
  from: { name: '', email: '' },
  participants: [],
  lastMessageAt: SENT,
  messageCount: 1,
  unread: false,
  hasAttachments: false,
  projectId: null,
  clientId: null,
  linkSource: null,
  mailboxIds: [],
  labels: ['INBOX'],
  mine: true,
  ...over,
});
const email = (
  from: [string, string],
  text: string,
  over: Partial<EmailMessage> = {},
): EmailMessage => ({
  id: 'm',
  threadId: 't',
  from: { name: from[0], email: from[1] },
  to: [{ name: '', email: 'projects@dabaran.com' }],
  cc: [],
  bcc: [],
  subject: 'x',
  sentAt: SENT,
  html: '',
  text,
  direction: 'inbound',
  sentById: null,
  attachments: [],
  ...over,
});
const run = (
  messages: EmailMessage[],
  over: Partial<ThreadSummary> = {},
  hints = [] as { clientId: string; projectId: string | null }[],
) =>
  analyseWithRules({
    thread: thread(over),
    messages,
    state,
    hints,
    internalDomains: ['dabaran.com'],
  });

test('a new enquiry: company from the signature, department, request as a task, gaps listed', () => {
  const a = run([
    email(
      ['Jordan Reyes', 'jordan@freshbakes.com'],
      `Hello,

Can you provide a quote for a new website and local SEO for our bakery? We have two locations and want online ordering.

Thanks,
Jordan Reyes
Owner
Fresh Bakes
+1 (415) 555-0134`,
    ),
  ]);
  assert.equal(a.kind, 'new_project_request');
  assert.equal(a.client.matchedClientId, null);
  assert.equal(a.client.legalName, 'Fresh Bakes');
  assert.deepEqual(
    [a.contact.name, a.contact.role, a.contact.phone],
    ['Jordan Reyes', 'Owner', '+1 (415) 555-0134'],
  );
  assert.equal(a.client.website, 'freshbakes.com');
  assert.equal(a.project.category, 'Development');
  assert.equal(a.project.suggestedName, 'Fresh Bakes Website');
  assert.equal(a.tasks[0].title, 'Provide a quote for a new website and local SEO for our bakery');
  assert.match(a.caveats ?? '', /No budget mentioned\. No deadline mentioned\./);
  assert.equal(a.model, 'rules');
});

test('budget and dates: monthly budgets kept as written, USD amounts read, deadlines dated', () => {
  const a = run([
    email(
      ['Sam Lee', 'sam@northwind.io'],
      `Hi team,
We'd like to launch a Google Ads campaign for our spring sale. Our budget is $3,500 per month.
We need the ads live by March 15 and would like to start next Monday.
Please send us a proposal ASAP.`,
    ),
  ]);
  assert.equal(a.project.category, 'PPC');
  assert.equal(a.project.budgetUsd, null);
  assert.equal(a.project.budgetNote, '$3,500 per month');
  assert.equal(a.project.dueDate, '2027-03-15', 'next March 15 after the email');
  assert.equal(a.project.plannedStart, '2026-12-14', 'the Monday after Thursday 10 Dec');
  assert.ok(a.tasks.some(t => t.title === 'Send us a proposal ASAP' && t.priority === 'urgent'));
  assert.deepEqual(findBudget('Our total budget is around $12k for the redesign.'), {
    usd: 12000,
    note: null,
  });
  assert.deepEqual(findBudget('We can spend £2,000 on this.'), { usd: null, note: '£2,000' });
  assert.deepEqual(findBudget('Call me on 0300 1234567.'), { usd: null, note: null });
});

test('a known client: matched from earlier conversations people linked from the same domain', () => {
  const a = run(
    [
      email(
        ['Taylor Chen', 'taylor@paramountlimo.example'],
        'Hi, could you share the PPC report for last week?',
      ),
    ],
    { subject: 'Report' },
    [
      { clientId: 'client-1', projectId: 'project-1' },
      { clientId: 'client-1', projectId: 'project-1' },
    ],
  );
  assert.equal(a.client.matchedClientId, 'client-1');
  assert.equal(a.project.matchedProjectId, 'project-1');
  assert.equal(a.kind, 'existing_project_update');
  assert.equal(a.confidence, 'high');
  assert.equal(a.tasks[0].title, 'Share the PPC report for last week');
});

test('job title stops at the company part of the signature line', () => {
  const a = run([
    email(
      ['Taylor Chen', 'taylor@paramountlimo.example'],
      'Can you send the report?\n\nTaylor Chen\nMarketing Lead · Paramount Limo',
    ),
  ]);
  assert.equal(a.contact.role, 'Marketing Lead');
  const b = run([email(['Ann', 'ann@x.example'], 'Please call me.\n\nAnn\nCo-founder')]);
  assert.equal(b.contact.role, 'Co-founder', 'a hyphen inside a word is kept');
});

test('a client named in the email is recognised without any history', () => {
  const a = run([
    email(
      ['Kim', 'kim@gmail.com'],
      'Hello from Northstar Studio! Please update the homepage banner.',
    ),
  ]);
  assert.equal(a.client.matchedClientId, 'client-2');
  assert.equal(a.client.website, null, 'a Gmail address says nothing about the company');
});

test('quoted earlier emails are ignored; internal-only mail is flagged', () => {
  const reply = `Thanks, Friday works.

On Tue, 8 Dec 2026, Dabaran wrote:
> Can you send the logo files?
> Please confirm the date.`;
  assert.equal(stripQuoted(reply), 'Thanks, Friday works.');
  const a = run([email(['Bo', 'bo@acme.example'], reply)]);
  assert.equal(a.tasks.length, 0);
  const internal = run([email(['Ayra', 'ayra@dabaran.com'], 'Can you check the schedule?')]);
  assert.equal(internal.kind, 'not_client_related');
});

test('dates: written, relative and month-end forms', () => {
  const sent = new Date(SENT);
  assert.equal(findDate('by 2027-01-20', sent), '2027-01-20');
  assert.equal(findDate('before the 15th of January', sent), '2027-01-15');
  assert.equal(findDate('Dec 18', sent), '2026-12-18');
  assert.equal(findDate('by Friday', sent), '2026-12-11');
  assert.equal(findDate('next Friday', sent), '2026-12-18');
  assert.equal(findDate('by the end of the month', sent), '2026-12-31');
  assert.equal(findDate('end of February', sent), '2027-02-28');
  assert.equal(findDate('no date here', sent), null);
});
