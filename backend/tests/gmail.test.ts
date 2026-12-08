/** Gmail parsing and the sync engine, against a fake Gmail and database. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  extractBody,
  parseAddressList,
  toIngestMessage,
  type GmailMessage,
} from '../src/google/gmail';
import { syncMailbox, type MailboxRow, type MailSyncContext } from '../src/google/mailSync';
import type { GoogleAuth } from '../src/google/auth';

const b64 = (s: string, enc: BufferEncoding = 'utf8') =>
  Buffer.from(s, enc).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
const h = (name: string, value: string) => ({ name, value });

test('address lists: quotes, commas in names, groups without addresses', () => {
  assert.deepEqual(
    parseAddressList(
      '"Chen, Taylor" <Taylor@X.com>, bob@y.com, Ann Lee <ann@z.com>, undisclosed-recipients:;',
    ),
    [
      { name: 'Chen, Taylor', email: 'taylor@x.com' },
      { name: '', email: 'bob@y.com' },
      { name: 'Ann Lee', email: 'ann@z.com' },
    ],
  );
});

const message: GmailMessage = {
  id: 'g1',
  threadId: 't1',
  labelIds: ['INBOX', 'UNREAD'],
  snippet: 'Can you confirm &amp; send?',
  internalDate: String(Date.UTC(2026, 11, 1, 10)),
  payload: {
    mimeType: 'multipart/mixed',
    headers: [
      h('From', 'Taylor Chen <taylor@client.com>'),
      h('To', 'projects@dabaran.com, "Khan, Nadia" <nadia@dabaran.com>'),
      h('Subject', 'Campaign update'),
      h('Message-ID', '<abc@client.com>'),
      h('In-Reply-To', '<prev@dabaran.com>'),
      h('References', '<root@dabaran.com> <prev@dabaran.com>'),
    ],
    parts: [
      {
        mimeType: 'multipart/alternative',
        parts: [
          {
            partId: '0.0',
            mimeType: 'text/plain',
            headers: [h('Content-Type', 'text/plain; charset=ISO-8859-1')],
            body: { data: b64('Café résumé', 'latin1') },
          },
          {
            partId: '0.1',
            mimeType: 'text/html',
            headers: [h('Content-Type', 'text/html; charset="UTF-8"')],
            body: { data: b64('<p>Café <b>résumé</b></p>') },
          },
        ],
      },
      {
        partId: '1',
        mimeType: 'application/pdf',
        filename: 'brief.pdf',
        headers: [h('Content-Disposition', 'attachment; filename="brief.pdf"')],
        body: { size: 1200, attachmentId: 'x' },
      },
      {
        partId: '2',
        mimeType: 'image/png',
        filename: 'logo.png',
        headers: [h('Content-ID', '<logo@1>'), h('Content-Disposition', 'inline')],
        body: { size: 50, attachmentId: 'y' },
      },
    ],
  },
};

test('a Gmail message → what the database stores', () => {
  const m = toIngestMessage(message, 'projects@dabaran.com');
  assert.equal(m.internet_message_id, '<abc@client.com>');
  assert.equal(m.in_reply_to, '<prev@dabaran.com>');
  assert.deepEqual(m.references, ['<root@dabaran.com>', '<prev@dabaran.com>']);
  assert.deepEqual([m.from_name, m.from_address], ['Taylor Chen', 'taylor@client.com']);
  assert.deepEqual(
    m.to.map(a => a.email),
    ['projects@dabaran.com', 'nadia@dabaran.com'],
  );
  assert.equal(m.sent_at, '2026-12-01T10:00:00.000Z');
  assert.equal(m.snippet, 'Can you confirm & send?');
  assert.equal(m.is_unread, true);
  assert.equal(m.direction, 'inbound');
  assert.deepEqual(
    m.attachments.map(a => [a.filename, a.is_inline, a.content_id, a.part_id]),
    [
      ['brief.pdf', false, null, '1'],
      ['logo.png', true, 'logo@1', '2'],
    ],
  );
  const sent = toIngestMessage(
    {
      ...message,
      id: 'g2',
      labelIds: ['SENT'],
      payload: { headers: [h('From', 'projects@dabaran.com')] },
    },
    'projects@dabaran.com',
  );
  assert.equal(sent.direction, 'outbound');
  assert.equal(sent.internet_message_id, '<gmail-g2@projects@dabaran.com>');
});

test('bodies: HTML and text found in nested parts, in their own character sets', () => {
  assert.deepEqual(extractBody(message), {
    html: '<p>Café <b>résumé</b></p>',
    text: 'Café résumé',
  });
});

// ─── Sync engine ─────────────────────────────────────────────────────────────

/** A database stand-in that records what the sync does. */
function fakeDb(pendingReads: string[] = []) {
  const rpc: { name: string; args: Record<string, unknown> }[] = [];
  const updates: { table: string; changes: Record<string, unknown> }[] = [];
  const builder = (table: string) => {
    const state: { changes?: Record<string, unknown> } = {};
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'neq', 'in', 'limit', 'order']) chain[m] = () => chain;
    chain.update = (changes: Record<string, unknown>) => ((state.changes = changes), chain);
    chain.then = (resolve: (v: unknown) => void) => {
      if (state.changes) updates.push({ table, changes: state.changes });
      const data =
        !state.changes && table === 'email_message_sources'
          ? pendingReads.map(id => ({ gmail_message_id: id }))
          : null;
      resolve({ data, error: null });
    };
    return chain;
  };
  const db = {
    from: builder,
    rpc: async (name: string, args: Record<string, unknown>) => (
      rpc.push({ name, args }),
      { data: null, error: null }
    ),
  } as unknown as SupabaseClient;
  return { db, rpc, updates };
}

/** A Gmail stand-in: two pages of threads, history, and a log of calls. */
function fakeGmail(options: { historyExpired?: boolean } = {}) {
  const calls: string[] = [];
  const thread = (id: string) => ({
    id,
    messages: [
      { ...message, id: `${id}-a`, threadId: id },
      { ...message, id: `${id}-trash`, threadId: id, labelIds: ['TRASH'] },
      { ...message, id: `${id}-draft`, threadId: id, labelIds: ['DRAFT'] },
    ],
  });
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const path = url.replace('https://gmail.googleapis.com/gmail/v1/users/me', '');
    calls.push(
      `${init?.method ?? 'GET'} ${path.split('?')[0]}${path.includes('pageToken=p2') ? ' p2' : ''}`,
    );
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (path === '/profile')
      return json({ emailAddress: 'projects@dabaran.com', historyId: '100' });
    if (path.startsWith('/threads?')) {
      return path.includes('pageToken=p2')
        ? json({ threads: [{ id: 't3' }] })
        : json({ threads: [{ id: 't1' }, { id: 't2' }], nextPageToken: 'p2' });
    }
    if (path.startsWith('/threads/')) return json(thread(path.slice(9).split('?')[0]));
    if (path.startsWith('/history')) {
      if (options.historyExpired) return json({}, 404);
      return json({
        historyId: '150',
        history: [
          { messagesAdded: [{ message: { id: 'n1', threadId: 't9' } }] },
          { messagesDeleted: [{ message: { id: 'old1', threadId: 't1' } }] },
        ],
      });
    }
    if (path === '/messages/batchModify') return new Response(null, { status: 204 });
    return json({}, 404);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const auth = { accessToken: async () => 'token' } as unknown as GoogleAuth;
const mailbox = (over: Partial<MailboxRow> = {}): MailboxRow => ({
  id: 'mb1',
  address: 'projects@dabaran.com',
  display_name: 'Projects',
  kind: 'shared',
  connection_status: 'connected',
  gmail_history_id: null,
  import_page_token: null,
  import_started_at: null,
  import_done_at: null,
  imported_threads: 0,
  last_synced_at: null,
  sync_error: null,
  ...over,
});
const ctx = (db: SupabaseClient, fetchImpl: typeof fetch, ms = 30_000): MailSyncContext => ({
  auth,
  vercelOidcToken: 'oidc',
  db,
  deadline: Date.now() + ms,
  fetchImpl,
});

test('first import: every page, Trash kept as a folder, drafts left out, progress saved', async () => {
  const { db, rpc, updates } = fakeDb();
  const gmail = fakeGmail();
  const box = mailbox();
  assert.equal(await syncMailbox(ctx(db, gmail.fetchImpl), box), true);
  const ingested = rpc.filter(r => r.name === 'ingest_gmail_thread');
  assert.deepEqual(
    ingested.map(r => r.args.p_gmail_thread_id),
    ['t1', 't2', 't3'],
  );
  assert.deepEqual(
    (ingested[0].args.p_messages as { gmail_id: string }[]).map(m => m.gmail_id),
    ['t1-a', 't1-trash'],
  );
  assert.ok(
    rpc.some(
      r => r.name === 'remove_gmail_messages' && (r.args.p_gmail_ids as string[])[0] === 't1-draft',
    ),
  );
  assert.ok(gmail.calls.includes('GET /threads p2'), 'second page fetched');
  assert.ok(
    updates.some(u => u.changes.gmail_history_id === '100'),
    'history id remembered before importing',
  );
  assert.ok(
    updates.some(u => u.changes.import_page_token === 'p2'),
    'bookmark saved after page 1',
  );
  const finished = updates.find(u => u.changes.import_done_at);
  assert.equal(finished?.changes.imported_threads, 3);
  assert.equal(box.import_done_at !== null, true);
});

test('out of time: stops early and keeps the bookmark', async () => {
  const { db, rpc } = fakeDb();
  const gmail = fakeGmail();
  const box = mailbox({ import_started_at: '2026-12-01T00:00:00Z', gmail_history_id: '100' });
  assert.equal(await syncMailbox(ctx(db, gmail.fetchImpl, 1_000), box), false);
  assert.equal(rpc.filter(r => r.name === 'ingest_gmail_thread').length, 0);
  assert.equal(box.import_page_token, null);
});

test('after the import: catches up on new and deleted mail, then tells Gmail what was read', async () => {
  const { db, rpc, updates } = fakeDb(['r1', 'r2']);
  const gmail = fakeGmail();
  const box = mailbox({ import_started_at: 'x', import_done_at: 'y', gmail_history_id: '120' });
  assert.equal(await syncMailbox(ctx(db, gmail.fetchImpl), box), true);
  assert.deepEqual(rpc.find(r => r.name === 'remove_gmail_messages')?.args.p_gmail_ids, ['old1']);
  assert.ok(rpc.some(r => r.name === 'ingest_gmail_thread' && r.args.p_gmail_thread_id === 't9'));
  assert.ok(updates.some(u => u.changes.gmail_history_id === '150'));
  assert.ok(gmail.calls.includes('POST /messages/batchModify'));
  assert.ok(
    updates.some(
      u => u.table === 'email_message_sources' && u.changes.needs_gmail_update === false,
    ),
  );
  assert.ok(updates.some(u => u.changes.sync_error === null && u.changes.last_synced_at));
});

test('Gmail history too old: imports again instead of failing', async () => {
  const { db, rpc, updates } = fakeDb();
  const gmail = fakeGmail({ historyExpired: true });
  const box = mailbox({ import_started_at: 'x', import_done_at: 'y', gmail_history_id: '1' });
  assert.equal(await syncMailbox(ctx(db, gmail.fetchImpl), box), true);
  assert.ok(updates.some(u => u.changes.import_done_at === null));
  assert.equal(rpc.filter(r => r.name === 'ingest_gmail_thread').length, 3);
});

test('a mailbox Google refuses is marked with the reason, not retried forever', async () => {
  const { db, updates } = fakeDb();
  const { GoogleAuthError } = await import('../src/google/auth');
  const refusing = {
    accessToken: async () => {
      throw new GoogleAuthError('token', 'Google refused access for x: invalid_grant');
    },
  } as unknown as GoogleAuth;
  const result = await syncMailbox(
    { ...ctx(db, fakeGmail().fetchImpl), auth: refusing },
    mailbox(),
  );
  assert.equal(result, false);
  const failed = updates.find(u => u.changes.sync_error);
  assert.match(String(failed?.changes.sync_error), /invalid_grant/);
  assert.equal(failed?.changes.connection_status, 'error');
});
