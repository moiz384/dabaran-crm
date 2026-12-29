// Email rules. Run with: npm test -w @dabaran/shared
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../src/index';

const a = (email: string, name = '') => ({ name, email });

test('who can read a conversation', () => {
  const linked = { projectId: 'p1', clientId: 'c1', mailboxIds: ['mb-x'], assignedTo: null };
  const unlinked = { projectId: null, clientId: null, mailboxIds: ['mb-x'], assignedTo: null };
  const none = new Set<string>();
  assert.equal(d.canReadThread(linked, none, 'u1'), true);
  assert.equal(d.canReadThread(unlinked, none, 'u1'), false);
  assert.equal(d.canReadThread(unlinked, new Set(['mb-x']), 'u1'), true);
  // Assigned to you: readable even though it's in someone else's mailbox.
  assert.equal(d.canReadThread({ ...unlinked, assignedTo: 'u1' }, none, 'u1'), true);
  assert.equal(d.canReadThread({ ...unlinked, assignedTo: 'u2' }, none, 'u1'), false);
});

test('tag names and colors', () => {
  assert.deepEqual(d.validateTagInput('  Needs   design ', 'pink'), {
    name: 'Needs design',
    color: 'pink',
  });
  assert.throws(() => d.validateTagInput('   ', 'red'), /Name the tag/);
  assert.throws(() => d.validateTagInput('x'.repeat(31), 'red'), /30 characters/);
  assert.throws(() => d.validateTagInput('Design', 'neon'), /tag colors/);
});

test('reply goes to the latest sender; reply all adds the others, never ourselves', () => {
  const box = 'projects@dabaran.com';
  const messages = [
    { from: a(box), to: [a('client@acme.example')], cc: [] },
    {
      from: a('client@acme.example', 'Client'),
      to: [a(box), a('boss@acme.example')],
      cc: [a('Projects@Dabaran.com'), a('nadia@dabaran.com')],
    },
  ];
  assert.deepEqual(d.replyRecipients(messages, box, false), {
    to: [a('client@acme.example', 'Client')],
    cc: [],
  });
  const all = d.replyRecipients(messages, box, true);
  assert.deepEqual(
    all.cc.map(x => x.email),
    ['boss@acme.example', 'nadia@dabaran.com'],
  );
  // Only our own messages so far: follow up with the same people.
  assert.deepEqual(d.replyRecipients([messages[0]], box, false).to, [a('client@acme.example')]);
});

test('subjects and plain text', () => {
  assert.equal(d.replySubject('Campaign update'), 'Re: Campaign update');
  assert.equal(d.replySubject('RE: Campaign update'), 'RE: Campaign update');
  assert.equal(
    d.htmlToText('<p>Hi&nbsp;<b>there</b></p><script>x()</script><p>Bye</p>'),
    'Hi there\nBye',
  );
  assert.equal(d.htmlToText('<tr><td>Mon</td><td>Fixes</td></tr>'), 'Mon Fixes');
  assert.deepEqual(d.parseAddressList('a@x.com, b@y.com;c@z.com'), [
    'a@x.com',
    'b@y.com',
    'c@z.com',
  ]);
});

test('sending rules: permission, recipients, body, and internal-only mailboxes', () => {
  const client = {
    address: 'projects@dabaran.com',
    canSend: true,
    canEmailClients: true,
    status: 'connected' as const,
  };
  const internal = { ...client, address: 'ops@kinetic-flow.com', canEmailClients: false };
  const ok = { to: ['client@acme.example'], cc: [], html: '<p>Hello</p>', subject: 'Hi' };
  assert.doesNotThrow(() => d.validateOutgoingEmail({ mailbox: client, ...ok }));
  assert.throws(
    () => d.validateOutgoingEmail({ mailbox: { ...client, canSend: false }, ...ok }),
    /permission/,
  );
  assert.throws(() => d.validateOutgoingEmail({ mailbox: client, ...ok, to: [] }), /recipient/);
  assert.throws(() => d.validateOutgoingEmail({ mailbox: client, ...ok, to: ['nope'] }), /valid/);
  assert.throws(
    () => d.validateOutgoingEmail({ mailbox: client, ...ok, html: '<p> </p>' }),
    /Write/,
  );
  assert.throws(() => d.validateOutgoingEmail({ mailbox: internal, ...ok }), /internal email only/);
  assert.doesNotThrow(() =>
    d.validateOutgoingEmail({ mailbox: internal, ...ok, to: ['nadia@dabaran.com'] }),
  );
});

test('folders follow Gmail: sent-only mail is not in the Inbox; spam and trash stay out', () => {
  const at = (...labels: string[]) => ({ labels, mine: true });
  assert.equal(d.inFolder(at('SENT'), 'inbox'), false);
  assert.equal(d.inFolder(at('SENT'), 'sent'), true);
  assert.equal(d.inFolder(at('INBOX', 'SENT', 'STARRED'), 'inbox'), true);
  assert.equal(d.inFolder(at('INBOX', 'STARRED'), 'starred'), true);
  assert.equal(d.inFolder(at('INBOX', 'TRASH'), 'inbox'), false);
  assert.equal(d.inFolder(at('INBOX', 'TRASH'), 'trash'), true);
  assert.equal(d.inFolder(at('SPAM'), 'all'), false);
  assert.equal(d.inFolder(at('SPAM'), 'spam'), true);
  assert.equal(
    d.inFolder({ labels: [], mine: false }, 'all'),
    false,
    "a colleague's linked conversation isn't in your mail",
  );
  assert.equal(d.inFolder(at(), 'all'), true, 'archived mail with no labels is still in All mail');
  assert.equal(d.inFolder(at('SENT', 'TRASH'), 'sent'), false);
});

test('extra Cc/Bcc: no duplicates, nobody twice', () => {
  const to = [{ name: 'T', email: 'taylor@client.com' }];
  assert.deepEqual(
    d
      .addAddresses([], ['boss@client.com', 'Taylor@client.com', 'boss@client.com', ' '], to)
      .map(a => a.email),
    ['boss@client.com'],
  );
  const internal = {
    address: 'ops@kinetic-flow.com',
    canSend: true,
    canEmailClients: false,
    status: 'connected' as const,
  };
  assert.throws(
    () =>
      d.validateOutgoingEmail({
        mailbox: internal,
        to: ['nadia@dabaran.com'],
        cc: [],
        bcc: ['client@acme.example'],
        html: '<p>x</p>',
        subject: 's',
      }),
    /internal email only/,
    'Bcc counts for the internal-only rule too',
  );
});

test("emails you're on: sender, To, Cc or Bcc of any message", () => {
  const msg = (from: string, to: string[], cc: string[] = [], bcc: string[] = []) => ({
    from: a(from),
    to: to.map(e => a(e)),
    cc: cc.map(e => a(e)),
    bcc: bcc.map(e => a(e)),
  });
  const thread = [
    msg('client@x.com', ['ali@dabaran.com']),
    msg('ali@dabaran.com', ['client@x.com'], [], ['Asad@Dabaran.com']),
  ];
  assert.equal(d.isOnMessages(thread, ['asad@dabaran.com']), true);
  assert.equal(d.isOnMessages(thread, [' ALI@dabaran.com ']), true);
  assert.equal(d.isOnMessages(thread, ['anas@dabaran.com']), false);
  const unlinked = { projectId: null, clientId: null, mailboxIds: ['mb-ali'], assignedTo: null };
  assert.equal(d.canReadThread(unlinked, new Set(), 'u1'), false);
  assert.equal(d.canReadThread({ ...unlinked, involved: true }, new Set(), 'u1'), true);
});
