/** Conversation actions against a fake Gmail and database. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Mailbox } from '@dabaran/shared';
import { applyThreadAction } from '../src/google/mailActions';
import type { GoogleAuth } from '../src/google/auth';

const mine: Mailbox = {
  id: 'mb-me',
  address: 'me@dabaran.com',
  displayName: 'Me',
  kind: 'personal',
  status: 'connected',
  canRead: true,
  canSend: true,
  canEmailClients: true,
  lastSyncedAt: null,
};

function setup(sources: { gmail_thread_id: string; mailbox_id: string }[]) {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const path = url.replace('https://gmail.googleapis.com/gmail/v1/users/me', '').split('?')[0];
    calls.push({
      method: init?.method ?? 'GET',
      path,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    if (path === '/threads/g1' && (init?.method ?? 'GET') === 'GET') {
      return new Response(
        JSON.stringify({
          id: 'g1',
          messages: [
            {
              id: 'm1',
              threadId: 'g1',
              labelIds: ['INBOX'],
              internalDate: '1',
              payload: { headers: [] },
            },
            {
              id: 'm2',
              threadId: 'g1',
              labelIds: ['INBOX'],
              internalDate: '2',
              payload: { headers: [] },
            },
            {
              id: 'd1',
              threadId: 'g1',
              labelIds: ['DRAFT'],
              internalDate: '3',
              payload: { headers: [] },
            },
          ],
        }),
      );
    }
    return new Response('{}');
  }) as typeof fetch;
  const rpc: string[] = [];
  const updates: Record<string, unknown>[] = [];
  const chain = () => {
    const c: Record<string, unknown> = {};
    let changes: Record<string, unknown> | null = null;
    for (const m of ['select', 'eq', 'in']) c[m] = () => c;
    c.update = (ch: Record<string, unknown>) => ((changes = ch), c);
    c.then = (resolve: (v: unknown) => void) => {
      if (changes) updates.push(changes);
      resolve({ data: changes ? null : sources, error: null });
    };
    return c;
  };
  const db = {
    from: chain,
    rpc: async (name: string) => (rpc.push(name), { data: null, error: null }),
  } as unknown as SupabaseClient;
  const ctx = {
    auth: { accessToken: async () => 'token' } as unknown as GoogleAuth,
    vercelOidcToken: 'oidc',
    db,
    deadline: Date.now() + 30_000,
    fetchImpl,
  };
  return { ctx, calls, rpc, updates };
}

test('archive and spam change Gmail labels on your copy, then read Gmail’s result back', async () => {
  const s = setup([{ gmail_thread_id: 'g1', mailbox_id: 'mb-me' }]);
  await applyThreadAction(s.ctx, { threadId: 't', action: 'archive', myMailboxes: [mine] });
  assert.deepEqual(s.calls[0], {
    method: 'POST',
    path: '/threads/g1/modify',
    body: { addLabelIds: [], removeLabelIds: ['INBOX'] },
  });
  assert.ok(
    s.calls.some(c => c.method === 'GET' && c.path === '/threads/g1'),
    're-read from Gmail',
  );
  assert.ok(s.rpc.includes('ingest_gmail_thread'));

  const spam = setup([{ gmail_thread_id: 'g1', mailbox_id: 'mb-me' }]);
  await applyThreadAction(spam.ctx, { threadId: 't', action: 'spam', myMailboxes: [mine] });
  assert.deepEqual(spam.calls[0].body, { addLabelIds: ['SPAM'], removeLabelIds: ['INBOX'] });
});

test('delete moves to Trash with Gmail’s own trash; restore untrashes', async () => {
  const s = setup([{ gmail_thread_id: 'g1', mailbox_id: 'mb-me' }]);
  await applyThreadAction(s.ctx, { threadId: 't', action: 'trash', myMailboxes: [mine] });
  assert.equal(s.calls[0].path, '/threads/g1/trash');
  const r = setup([{ gmail_thread_id: 'g1', mailbox_id: 'mb-me' }]);
  await applyThreadAction(r.ctx, { threadId: 't', action: 'untrash', myMailboxes: [mine] });
  assert.equal(r.calls[0].path, '/threads/g1/untrash');
});

test('mark unread: the latest message (not a draft), and a pending "read" is cancelled', async () => {
  const s = setup([{ gmail_thread_id: 'g1', mailbox_id: 'mb-me' }]);
  await applyThreadAction(s.ctx, { threadId: 't', action: 'unread', myMailboxes: [mine] });
  assert.deepEqual(s.updates[0], { needs_gmail_update: false });
  const modify = s.calls.find(c => c.path.endsWith('/modify'))!;
  assert.deepEqual(modify, {
    method: 'POST',
    path: '/messages/m2/modify',
    body: { addLabelIds: ['UNREAD'], removeLabelIds: [] },
  });
});

test('not in your mailbox: refused, nothing sent to Gmail', async () => {
  const s = setup([]);
  await assert.rejects(
    applyThreadAction(s.ctx, { threadId: 't', action: 'trash', myMailboxes: [mine] }),
    /isn't in your mailbox/,
  );
  assert.equal(s.calls.length, 0);
});
