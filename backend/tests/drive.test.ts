/** Google Drive upload pieces, against a fake Google. Run with: npm test -w @dabaran/backend */
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { driveAccount, sendPiece } from '../src/google/drive';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function fakeGoogle(reply: () => Response) {
  const sent: { url: string; headers: Record<string, string> }[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    sent.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    return reply();
  }) as typeof fetch;
  return sent;
}

test('the shared drive is used as the dabaran.com admin', () => {
  assert.equal(driveAccount(['moiz@kinetic-flow.com', 'web@dabaran.com']), 'web@dabaran.com');
  assert.equal(driveAccount(['moiz@kinetic-flow.com']), 'moiz@kinetic-flow.com');
  assert.equal(driveAccount([]), null);
});

test('a middle piece: Google says how much it has (308 + Range)', async () => {
  const sent = fakeGoogle(
    () => new Response(null, { status: 308, headers: { Range: 'bytes=0-3145727' } }),
  );
  const result = await sendPiece('https://upload.example/session', Buffer.alloc(3145728), 0, 5e6);
  assert.deepEqual(result, { received: 3145728 });
  assert.equal(sent[0].headers['Content-Range'], 'bytes 0-3145727/5000000');
});

test('the last piece: Google returns the file', async () => {
  const file = {
    id: 'f1',
    name: 'audit.pdf',
    mimeType: 'application/pdf',
    webViewLink: 'https://drive.google.com/file/d/f1/view',
  };
  fakeGoogle(() => Response.json(file, { status: 200 }));
  const result = await sendPiece(
    'https://upload.example/session',
    Buffer.alloc(10),
    3145728,
    3145738,
  );
  assert.deepEqual(result, { received: 3145738, file });
});

test('an expired upload asks to try again', async () => {
  fakeGoogle(() => new Response('gone', { status: 404 }));
  await assert.rejects(
    sendPiece('https://upload.example/session', Buffer.alloc(10), 0, 10),
    /expired/,
  );
});
