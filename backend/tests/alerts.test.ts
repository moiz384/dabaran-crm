/** Notification email alerts against a fake Gmail and database. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { GoogleAuth } from '../src/google/auth';
import { isHidden } from '../src/google/gmail';
import { buildAlertEmail, deliverNotificationEmails } from '../src/google/notificationEmails';

type Row = Record<string, any>;

/** Just enough of the Supabase query builder: equality / null filters, update, select. */
function fakeDb(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    let changes: Row | null = null;
    let wantRows = false;
    const q: Record<string, unknown> = {};
    q.select = () => ((wantRows = true), q);
    q.update = (c: Row) => ((changes = c), q);
    q.is = (k: string, v: unknown) => (filters.push(r => (r[k] ?? null) === v), q);
    q.eq = (k: string, v: unknown) => (filters.push(r => r[k] === v), q);
    q.in = (k: string, vs: unknown[]) => (filters.push(r => vs.includes(r[k])), q);
    for (const m of ['gte', 'lte', 'order', 'limit']) q[m] = () => q;
    q.then = (resolve: (v: unknown) => void) => {
      const rows = tables[table].filter(r => filters.every(f => f(r)));
      if (changes) for (const r of rows) Object.assign(r, changes);
      const data = rows.map(r =>
        table === 'notifications'
          ? { ...r, profiles: tables.profiles.find(p => p.id === r.recipient_id) ?? null }
          : { ...r },
      );
      resolve({ data: changes && !wantRows ? null : data, error: null });
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

function setup(failFor: string[] = [], excluded: string[] = []) {
  const notice = (id: string, recipient: string, title: string, message: string) => ({
    id,
    recipient_id: recipient,
    type: 'task_assigned',
    title,
    message,
    created_at: '2026-12-15T10:00:00Z',
    read_at: null,
    resolved_at: null,
    emailed_at: null,
  });
  const tables: Record<string, Row[]> = {
    profiles: [
      { id: 'ayra', display_name: 'Ayra Khan', email_alerts: true, is_active: true },
      { id: 'bob', display_name: 'Bob', email_alerts: false, is_active: true },
      {
        id: 'cara',
        display_name: 'Cara',
        email: 'cara@dabaran.com',
        email_alerts: true,
        is_active: true,
      },
      { id: 'dan', display_name: 'Dan', email_alerts: true, is_active: true },
    ],
    mailboxes: [
      {
        owner_id: 'ayra',
        address: 'ayra@dabaran.com',
        kind: 'personal',
        connection_status: 'connected',
      },
      {
        owner_id: 'bob',
        address: 'bob@dabaran.com',
        kind: 'personal',
        connection_status: 'connected',
      },
      {
        owner_id: 'dan',
        address: 'dan@dabaran.com',
        kind: 'personal',
        connection_status: 'connected',
      },
      // Cara has no connected mailbox.
    ],
    mail_import_exclusions: excluded.map(email => ({ email })),
    notifications: [
      notice('n1', 'ayra', 'New task assigned', 'QA conversion events'),
      notice('n2', 'ayra', 'Email assigned to you', 'Nadia assigned you "<Logo> & files"'),
      notice('n3', 'bob', 'New task assigned', 'Bob task'),
      notice('n4', 'cara', 'New task assigned', 'Cara task'),
      notice('n5', 'dan', 'New task assigned', 'Dan task'),
    ],
  };
  const inserted: { user: string; body: { raw: string; labelIds: string[] } }[] = [];
  let user = '';
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (failFor.includes(user))
      return new Response('{"error":{"message":"boom"}}', { status: 500 });
    assert.match(url, /\/messages\?internalDateSource=dateHeader$/);
    inserted.push({ user, body: JSON.parse(String(init?.body)) });
    return new Response('{"id":"x","threadId":"y"}');
  }) as typeof fetch;
  const ctx = {
    auth: {
      accessToken: async (_oidc: unknown, subject: string) => ((user = subject), 'token'),
    } as unknown as GoogleAuth,
    vercelOidcToken: undefined,
    db: fakeDb(tables),
    deadline: Date.now() + 60_000,
    fetchImpl,
  };
  return { tables, inserted, ctx };
}

const decode = (raw: string) =>
  Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
/** The HTML part of a MIME email (base64 in the message). */
const htmlPart = (mime: string) => {
  const m = mime.match(
    /text\/html; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--/,
  );
  return Buffer.from((m?.[1] ?? '').replace(/\r\n/g, ''), 'base64').toString('utf8');
};

test('alert email: one notice uses it as the subject; text is escaped; links open the notice', () => {
  const one = buildAlertEmail(
    { name: 'Ayra Khan', email: 'ayra@dabaran.com' },
    [
      {
        id: 'n1',
        type: 'task_assigned',
        title: 'New task assigned',
        message: '<b>QA</b> & go',
        createdAt: '',
      },
    ],
    'https://crm.example/',
  );
  assert.equal(one.subject, 'New task assigned: <b>QA</b> & go');
  assert.match(one.html, /Hi Ayra,/);
  assert.match(one.html, /&lt;b&gt;QA&lt;\/b&gt; &amp; go/);
  assert.doesNotMatch(one.html, /<b>QA/);
  assert.match(one.html, /href="https:\/\/crm\.example\/\?notice=n1"/);
  assert.match(one.text, /https:\/\/crm\.example\/\?notice=n1/);

  const many = buildAlertEmail(
    { name: '', email: 'x@dabaran.com' },
    [
      { id: 'a', type: 'task_assigned', title: 'A', message: 'a', createdAt: '' },
      { id: 'b', type: 'email_assigned', title: 'B', message: 'b', createdAt: '' },
    ],
    '',
  );
  assert.equal(many.subject, '2 new notifications in Dabaran CRM');
  assert.match(many.html, /Hi there,/);
  assert.doesNotMatch(many.html, /href=/, 'no links without APP_URL');
});

test('alerts go into each person’s own inbox, one email each; off / no mailbox are skipped', async () => {
  const { tables, inserted, ctx } = setup();
  const result = await deliverNotificationEmails(ctx, 'https://crm.example');
  assert.deepEqual(result, { emailed: 2, skipped: 2, failed: 0 });
  assert.deepEqual(
    inserted.map(i => i.user),
    ['ayra@dabaran.com', 'dan@dabaran.com'],
  );
  const ayra = inserted[0];
  assert.deepEqual(ayra.body.labelIds, ['INBOX', 'UNREAD']);
  const mime = decode(ayra.body.raw);
  assert.match(mime, /^From: "Dabaran CRM" <no-reply@dabaran\.com>/m);
  assert.match(mime, /^To: "Ayra Khan" <ayra@dabaran\.com>/m);
  assert.match(mime, /^X-Dabaran-CRM-Alert: notification/m);
  assert.match(mime, /^Subject: 2 new notifications in Dabaran CRM/m);
  assert.match(htmlPart(mime), /&lt;Logo&gt; &amp; files/);
  // Everything handled is marked, so nothing is emailed twice.
  assert.ok(tables.notifications.every(n => n.emailed_at));
  assert.deepEqual(await deliverNotificationEmails(ctx, ''), { emailed: 0, skipped: 0, failed: 0 });
});

test('a failed alert is put back for the next run', async () => {
  const { tables, inserted, ctx } = setup(['dan@dabaran.com']);
  const result = await deliverNotificationEmails(ctx, '');
  assert.deepEqual(result, { emailed: 1, skipped: 2, failed: 1 });
  assert.equal(tables.notifications.find(n => n.id === 'n5')?.emailed_at, null);
  assert.ok(tables.notifications.find(n => n.id === 'n1')?.emailed_at);
  assert.equal(inserted.length, 1);
});

test('the mail sync never imports the CRM’s own alerts', () => {
  const alert = {
    id: 'm',
    threadId: 't',
    labelIds: ['INBOX', 'UNREAD'],
    payload: { headers: [{ name: 'X-Dabaran-CRM-Alert', value: 'notification' }] },
  };
  assert.equal(isHidden(alert), true);
  assert.equal(isHidden({ ...alert, payload: { headers: [] } }), false);
});

test("someone whose Gmail isn't imported still gets alerts in their inbox", async () => {
  const { inserted, ctx } = setup([], ['cara@dabaran.com']);
  const result = await deliverNotificationEmails(ctx, '');
  assert.deepEqual(result, { emailed: 3, skipped: 1, failed: 0 });
  assert.ok(inserted.some(i => i.user === 'cara@dabaran.com'));
});
