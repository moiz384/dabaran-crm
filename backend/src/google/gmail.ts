/**
 * Gmail API calls and message parsing for the sync. Every call acts as one mailbox's owner
 * (domain-wide delegation), with an access token from google/auth.ts.
 */
import type { EmailAddress } from '@dabaran/shared';

type Fetch = typeof fetch;
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

/** Gmail no longer has history that old; the mailbox must be imported again. */
export class HistoryExpiredError extends Error {}

export interface GmailHeader {
  name: string;
  value: string;
}
export interface GmailPart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { size?: number; attachmentId?: string; data?: string };
  parts?: GmailPart[];
}
export interface GmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPart;
}

/** Message fields without body data (several part levels), to keep imports light. */
const PART = 'partId,mimeType,filename,headers,body(size,attachmentId)';
const PART_FIELDS = `${PART},parts(${PART},parts(${PART},parts(${PART},parts(${PART}))))`;
const MESSAGE_FIELDS = `id,threadId,labelIds,snippet,internalDate,payload(${PART_FIELDS})`;

export function gmailClient(token: string, fetchImpl: Fetch = fetch) {
  async function call<T>(path: string, init: RequestInit = {}, attempt = 0): Promise<T | null> {
    const res = await fetchImpl(API + path, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      // A stuck request must not use up the whole run (functions are cut off at 60 s).
      // Sending and attachments move more data, so they get longer.
      signal: AbortSignal.timeout(
        init.method === 'POST' || path.includes('/attachments/') ? 30_000 : 10_000,
      ),
    });
    if (res.status === 404) return null;
    // Per-user rate limits: wait and retry a couple of times.
    if ((res.status === 429 || res.status === 403) && attempt < 3) {
      const body = await res.clone().text();
      if (res.status === 429 || /rateLimitExceeded|userRateLimitExceeded/.test(body)) {
        await new Promise(r => setTimeout(r, 1000 * 2 ** attempt));
        return call<T>(path, init, attempt + 1);
      }
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new Error(`Gmail: ${body?.error?.message || `HTTP ${res.status}`}`);
    }
    return res.status === 204 ? ({} as T) : ((await res.json()) as T);
  }

  return {
    profile: async () => (await call<{ emailAddress: string; historyId: string }>('/profile'))!,

    listThreads: async (query: string, pageToken?: string) =>
      (await call<{ threads?: { id: string }[]; nextPageToken?: string }>(
        // includeSpamTrash: Spam and Trash are folders in the CRM too.
        `/threads?maxResults=50&includeSpamTrash=true&q=${encodeURIComponent(query)}` +
          (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''),
      )) ?? { threads: [] },

    /** Headers, labels and attachment details for every message; null if the thread is gone. */
    getThread: async (id: string) =>
      call<{ id: string; messages?: GmailMessage[] }>(
        `/threads/${encodeURIComponent(id)}?format=full&fields=${encodeURIComponent(`id,messages(${MESSAGE_FIELDS})`)}`,
      ),

    /** The whole message, bodies included. */
    getMessage: async (id: string) =>
      call<GmailMessage>(`/messages/${encodeURIComponent(id)}?format=full`),

    history: async (startHistoryId: string, pageToken?: string) => {
      const body = await call<{
        history?: {
          messagesAdded?: { message: { id: string; threadId: string } }[];
          messagesDeleted?: { message: { id: string; threadId: string } }[];
          labelsAdded?: { message: { id: string; threadId: string } }[];
          labelsRemoved?: { message: { id: string; threadId: string } }[];
        }[];
        historyId?: string;
        nextPageToken?: string;
      }>(
        `/history?startHistoryId=${encodeURIComponent(startHistoryId)}&maxResults=500` +
          (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''),
      );
      if (body === null) throw new HistoryExpiredError('Gmail history expired');
      return body;
    },

    /** Sends a raw email; `threadId` keeps it in that Gmail conversation. */
    send: async (raw: string, threadId?: string) =>
      (await call<{ id: string; threadId: string }>('/messages/send', {
        method: 'POST',
        body: JSON.stringify(threadId ? { raw, threadId } : { raw }),
      }))!,

    /**
     * Puts an email straight into this mailbox (nothing is sent), e.g. a CRM alert in the Inbox.
     * Gmail files it by the email's Date header.
     */
    insert: async (raw: string, labelIds: string[]) =>
      (await call<{ id: string; threadId: string }>('/messages?internalDateSource=dateHeader', {
        method: 'POST',
        body: JSON.stringify({ raw, labelIds }),
      }))!,

    /** An attachment's bytes (base64url in `data`). */
    getAttachment: async (messageId: string, attachmentId: string) =>
      call<{ data: string; size: number }>(
        `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
      ),

    /** Adds/removes labels on every message of a conversation. */
    modifyThread: async (id: string, add: string[], remove: string[]) => {
      await call(`/threads/${encodeURIComponent(id)}/modify`, {
        method: 'POST',
        body: JSON.stringify({ addLabelIds: add, removeLabelIds: remove }),
      });
    },

    /** Adds/removes labels on one message (e.g. UNREAD on the latest). */
    modifyMessage: async (id: string, add: string[], remove: string[]) => {
      await call(`/messages/${encodeURIComponent(id)}/modify`, {
        method: 'POST',
        body: JSON.stringify({ addLabelIds: add, removeLabelIds: remove }),
      });
    },

    /** Moves a conversation to Trash (Gmail empties it after 30 days). */
    trashThread: async (id: string) => {
      await call(`/threads/${encodeURIComponent(id)}/trash`, { method: 'POST' });
    },

    /** Takes a conversation back out of Trash. */
    untrashThread: async (id: string) => {
      await call(`/threads/${encodeURIComponent(id)}/untrash`, { method: 'POST' });
    },

    markRead: async (ids: string[]) => {
      await call('/messages/batchModify', {
        method: 'POST',
        body: JSON.stringify({ ids, removeLabelIds: ['UNREAD'] }),
      });
    },
  };
}

export type GmailClient = ReturnType<typeof gmailClient>;

// ─── Parsing ────────────────────────────────────────────────────────────────

const header = (part: GmailPart | undefined, name: string) =>
  part?.headers?.find(h => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';

/**
 * `"Chen, Taylor" <taylor@x.com>, bob@y.com, Ann <ann@z.com>` → addresses.
 * Commas inside quotes or angle brackets don't split.
 */
export function parseAddressList(value: string): EmailAddress[] {
  const out: EmailAddress[] = [];
  let current = '';
  let quoted = false;
  let angle = false;
  const flush = () => {
    const part = current.trim();
    current = '';
    if (!part) return;
    const m = part.match(/^(.*)<([^>]+)>\s*$/);
    const email = (m ? m[2] : part).trim().replace(/^mailto:/i, '');
    if (!email.includes('@')) return; // e.g. "undisclosed-recipients:;"
    const name = (m ? m[1] : '')
      .trim()
      .replace(/^"(.*)"$/, '$1')
      .replace(/\\"/g, '"');
    out.push({ name, email: email.toLowerCase() });
  };
  for (const ch of value) {
    if (ch === '"' && !angle) quoted = !quoted;
    else if (ch === '<' && !quoted) angle = true;
    else if (ch === '>' && !quoted) angle = false;
    if (ch === ',' && !quoted && !angle) flush();
    else current += ch;
  }
  flush();
  return out;
}

/** `<a@x> <b@y>` → ['<a@x>', '<b@y>'] */
const messageIds = (value: string) => value.match(/<[^<>\s]+>/g) ?? [];

/**
 * Never shown in the CRM: unsent drafts, Google Chat messages, and the CRM's own notification
 * alerts (marked with ALERT_HEADER). Spam and Trash are folders.
 */
export const HIDDEN_LABELS = ['DRAFT', 'CHAT'];
export const ALERT_HEADER = 'X-Dabaran-CRM-Alert';
export const isHidden = (m: GmailMessage) =>
  (m.labelIds ?? []).some(l => HIDDEN_LABELS.includes(l)) ||
  Boolean(header(m.payload, ALERT_HEADER));

export interface IngestAttachment {
  filename: string;
  mime_type: string;
  size_bytes: number;
  content_id: string | null;
  is_inline: boolean;
  part_id: string | null;
}

/** One message in the shape public.ingest_gmail_thread expects. */
export interface IngestMessage {
  gmail_id: string;
  internet_message_id: string;
  in_reply_to: string | null;
  references: string[];
  from_name: string;
  from_address: string;
  to: EmailAddress[];
  cc: EmailAddress[];
  bcc: EmailAddress[];
  reply_to: EmailAddress[];
  subject: string;
  sent_at: string;
  snippet: string;
  label_ids: string[];
  is_unread: boolean;
  direction: 'inbound' | 'outbound';
  attachments: IngestAttachment[];
}

function walk(part: GmailPart | undefined, visit: (p: GmailPart) => void) {
  if (!part) return;
  visit(part);
  for (const child of part.parts ?? []) walk(child, visit);
}

function attachmentsOf(payload: GmailPart | undefined): IngestAttachment[] {
  const found: IngestAttachment[] = [];
  walk(payload, p => {
    if (!p.filename) return;
    const disposition = header(p, 'Content-Disposition').toLowerCase();
    const contentId = header(p, 'Content-ID').replace(/^<|>$/g, '') || null;
    found.push({
      filename: p.filename,
      mime_type: p.mimeType || 'application/octet-stream',
      size_bytes: p.body?.size ?? 0,
      content_id: contentId,
      is_inline: Boolean(contentId) && !disposition.startsWith('attachment'),
      part_id: p.partId ?? null,
    });
  });
  return found;
}

export function toIngestMessage(m: GmailMessage, mailboxAddress: string): IngestMessage {
  const from = parseAddressList(header(m.payload, 'From'))[0] ?? { name: '', email: '' };
  const labels = m.labelIds ?? [];
  const sentByMailbox =
    labels.includes('SENT') || from.email.toLowerCase() === mailboxAddress.toLowerCase();
  const sentAt = m.internalDate
    ? new Date(Number(m.internalDate)).toISOString()
    : new Date(header(m.payload, 'Date') || Date.now()).toISOString();
  return {
    gmail_id: m.id,
    // Mail without a Message-ID still needs a stable key.
    internet_message_id:
      messageIds(header(m.payload, 'Message-ID'))[0] ?? `<gmail-${m.id}@${mailboxAddress}>`,
    in_reply_to: messageIds(header(m.payload, 'In-Reply-To'))[0] ?? null,
    references: messageIds(header(m.payload, 'References')),
    from_name: from.name,
    from_address: from.email,
    to: parseAddressList(header(m.payload, 'To')),
    cc: parseAddressList(header(m.payload, 'Cc')),
    bcc: parseAddressList(header(m.payload, 'Bcc')),
    reply_to: parseAddressList(header(m.payload, 'Reply-To')),
    subject: header(m.payload, 'Subject'),
    sent_at: sentAt,
    snippet: decodeEntities(m.snippet ?? ''),
    label_ids: labels,
    is_unread: labels.includes('UNREAD'),
    direction: sentByMailbox ? 'outbound' : 'inbound',
    attachments: attachmentsOf(m.payload),
  };
}

/** Gmail snippets come HTML-escaped. */
const decodeEntities = (s: string) =>
  s
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

function decodePart(part: GmailPart): string {
  const data = part.body?.data;
  if (!data) return '';
  const bytes = Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const charset = /charset="?([^";\s]+)"?/i.exec(header(part, 'Content-Type'))?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(charset.toLowerCase()).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/** The readable body of a full message: its HTML and/or plain text (not attachments). */
export function extractBody(m: GmailMessage): { html: string; text: string } {
  let html = '';
  let text = '';
  walk(m.payload, p => {
    if (p.filename) return; // attached files, not the message itself
    if (p.mimeType === 'text/html' && !html) html = decodePart(p);
    else if (p.mimeType === 'text/plain' && !text) text = decodePart(p);
  });
  return { html, text };
}
