/** Building and sending email from the CRM, against a fake Gmail and database. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { buildMime, encodeHeader, formatAddress, toGmailRaw } from '../src/google/mime';
import { quoteBlock, sendThroughGmail } from '../src/google/mailSend';
import type { GoogleAuth } from '../src/google/auth';

const decodePart = (mime: string, type: string) => {
  const m = mime.match(
    new RegExp(
      `Content-Type: ${type}[^\\r]*\\r\\nContent-Transfer-Encoding: base64\\r\\n\\r\\n([A-Za-z0-9+/=\\r\\n]+?)\\r\\n--`,
    ),
  );
  return m ? Buffer.from(m[1].replace(/\r\n/g, ''), 'base64').toString('utf8') : null;
};

test('addresses and subjects: quoted names, non-English text encoded', () => {
  assert.equal(
    formatAddress({ name: 'Chen, Taylor', email: 't@x.com' }),
    '"Chen, Taylor" <t@x.com>',
  );
  assert.equal(formatAddress({ name: '', email: 't@x.com' }), 't@x.com');
  assert.equal(encodeHeader('Hello'), 'Hello');
  assert.match(encodeHeader('Café résumé'), /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
  assert.equal(Buffer.from(encodeHeader('Café').slice(10, -2), 'base64').toString('utf8'), 'Café');
});

test('a reply: headers, both versions of the text, and an attachment', () => {
  const mime = buildMime(
    {
      from: { name: 'Ayra Khan', email: 'ayra@dabaran.com' },
      to: [{ name: 'Taylor', email: 'taylor@client.com' }],
      cc: [{ name: '', email: 'nadia@dabaran.com' }],
      subject: 'Re: Campaign update',
      html: '<p>Thursday <b>works</b></p>',
      text: 'Thursday works',
      inReplyTo: '<m2@client.com>',
      references: ['<m1@dabaran.com>', '<m2@client.com>'],
      attachments: [
        {
          filename: 'rapport été.pdf',
          mimeType: 'application/pdf',
          content: Buffer.from('%PDF-1.4 test'),
        },
      ],
    },
    '<fixed@dabaran.com>',
  );
  for (const line of [
    'From: "Ayra Khan" <ayra@dabaran.com>',
    'To: "Taylor" <taylor@client.com>',
    'Cc: nadia@dabaran.com',
    'Subject: Re: Campaign update',
    'Message-ID: <fixed@dabaran.com>',
    'In-Reply-To: <m2@client.com>',
    'References: <m1@dabaran.com> <m2@client.com>',
    'MIME-Version: 1.0',
  ])
    assert.ok(mime.includes(`${line}\r\n`), line);
  assert.match(mime, /Content-Type: multipart\/mixed; boundary=/);
  assert.equal(decodePart(mime, 'text/plain'), 'Thursday works');
  assert.equal(decodePart(mime, 'text/html'), '<p>Thursday <b>works</b></p>');
  assert.match(
    mime,
    /Content-Disposition: attachment; filename\*=UTF-8''rapport%20%C3%A9t%C3%A9\.pdf/,
  );
  assert.ok(mime.includes(Buffer.from('%PDF-1.4 test').toString('base64')));
  assert.doesNotMatch(toGmailRaw(mime), /[+/=]/);
});

test('Bcc is written as a header (Gmail delivers it and strips it for everyone else)', () => {
  const mime = buildMime({
    from: { name: '', email: 'ayra@dabaran.com' },
    to: [{ name: '', email: 't@client.com' }],
    cc: [],
    bcc: [{ name: 'Boss', email: 'boss@dabaran.com' }],
    subject: 'x',
    html: '<p>x</p>',
    text: 'x',
  });
  assert.match(mime, /\r\nBcc: "Boss" <boss@dabaran\.com>\r\n/);
  assert.doesNotMatch(
    buildMime({
      from: { name: '', email: 'a@b.com' },
      to: [{ name: '', email: 'c@d.com' }],
      cc: [],
      subject: 'x',
      html: 'x',
      text: 'x',
    }),
    /Bcc:/,
  );
});

test('the quote looks like Gmail’s, and keeps the earlier formatting safely', () => {
  const q = quoteBlock({
    internetMessageId: '<m@x>',
    references: [],
    from: { name: 'Taylor', email: 't@x.com' },
    sentAt: '2026-12-02T10:42:00Z',
    html: '<p onclick="x()">Hi <b>team</b></p><script>bad()</script>',
    text: 'Hi team',
  });
  assert.match(q.html, /class="gmail_quote"/);
  assert.match(q.html, /On 2 Dec 2026, 10:42 UTC, Taylor &lt;t@x\.com&gt; wrote:/);
  assert.match(q.html, /<p>Hi <b>team<\/b><\/p>/);
  assert.doesNotMatch(q.html, /onclick|script/);
  assert.match(q.text, /\n> Hi team$/);
});

test('sending: through Gmail in the same conversation, then copied back with who sent it', async () => {
  const calls: { url: string; body?: unknown }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.endsWith('/messages/send'))
      return new Response(JSON.stringify({ id: 'sent-1', threadId: 'gt-1' }));
    if (url.includes('/threads/gt-1')) {
      return new Response(
        JSON.stringify({
          id: 'gt-1',
          messages: [
            {
              id: 'sent-1',
              threadId: 'gt-1',
              labelIds: ['SENT'],
              internalDate: '1764670000000',
              payload: {
                headers: [
                  { name: 'From', value: 'ayra@dabaran.com' },
                  { name: 'Message-ID', value: '<new@dabaran.com>' },
                ],
              },
            },
          ],
        }),
      );
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  const rpc: { name: string; args: Record<string, unknown> }[] = [];
  const updates: Record<string, unknown>[] = [];
  const chain = (result: unknown) => {
    const c: Record<string, unknown> = {};
    for (const m of ['select', 'eq']) c[m] = () => c;
    c.maybeSingle = async () => ({ data: result, error: null });
    c.update = (changes: Record<string, unknown>) => (updates.push(changes), c);
    c.then = (resolve: (v: unknown) => void) => resolve({ data: null, error: null });
    return c;
  };
  const db = {
    from: (table: string) =>
      chain(table === 'email_message_sources' ? { message_id: 'crm-msg-1' } : null),
    rpc: async (name: string, args: Record<string, unknown>) => (
      rpc.push({ name, args }),
      { data: 'crm-thread-1', error: null }
    ),
  } as unknown as SupabaseClient;

  const threadId = await sendThroughGmail(
    {
      auth: { accessToken: async () => 'token' } as unknown as GoogleAuth,
      vercelOidcToken: 'oidc',
      db,
      deadline: Date.now() + 30_000,
      fetchImpl,
    },
    {
      mailbox: { id: 'mb-ayra', address: 'ayra@dabaran.com', displayName: 'Ayra Khan' },
      to: [{ name: 'Taylor', email: 'taylor@client.com' }],
      cc: [],
      subject: 'Re: Campaign update',
      html: '<p>Thursday works</p>',
      answering: {
        internetMessageId: '<m2@client.com>',
        references: ['<m1@x>'],
        from: { name: 'Taylor', email: 'taylor@client.com' },
        sentAt: '2026-12-02T10:42:00Z',
        html: '<p>When?</p>',
        text: 'When?',
      },
      gmailThreadId: 'gt-1',
      attachments: [
        {
          filename: 'a.txt',
          mimeType: 'text/plain',
          data: Buffer.from('hello').toString('base64'),
        },
      ],
      sentBy: 'profile-ayra',
    },
  );
  assert.equal(threadId, 'crm-thread-1');
  const send = calls.find(c => c.url.endsWith('/messages/send'))!.body as {
    raw: string;
    threadId: string;
  };
  assert.equal(send.threadId, 'gt-1');
  const mime = Buffer.from(send.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(
    'utf8',
  );
  assert.match(mime, /In-Reply-To: <m2@client\.com>/);
  assert.match(mime, /References: <m1@x> <m2@client\.com>/);
  assert.match(mime, /filename="a\.txt"/);
  assert.equal(rpc[0].name, 'ingest_gmail_thread');
  assert.equal(rpc[0].args.p_gmail_thread_id, 'gt-1');
  assert.equal(updates[0].sent_by, 'profile-ayra');
  assert.match(String(updates[0].body_html), /Thursday works.*gmail_quote/s);
});
