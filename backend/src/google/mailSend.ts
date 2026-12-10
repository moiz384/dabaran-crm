/**
 * Sending from the CRM through Gmail, and fetching attachments. Server-only.
 *
 * An email is sent as the mailbox's owner (domain-wide delegation), so it appears in their Sent
 * folder. Replies carry In-Reply-To / References and, when the sending mailbox holds the
 * conversation, Gmail's thread id, so they stay in the same conversation everywhere. The sent
 * email is then copied back into the CRM like any other.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  htmlToText,
  type EmailAddress,
  type Mailbox,
  type OutgoingAttachment,
} from '@dabaran/shared';
import { sanitizeReceivedHtml } from '../mail/sanitize';
import { GOOGLE_SCOPES } from './auth';
import { gmailClient, isHidden, toIngestMessage, type GmailPart } from './gmail';
import type { MailSyncContext } from './mailSync';
import { buildMime, toGmailRaw } from './mime';

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The message being answered, for the reply headers and the quote. */
export interface AnsweredMessage {
  internetMessageId: string;
  references: string[];
  from: EmailAddress;
  sentAt: string;
  html: string;
  text: string;
}

/** "On 2 Dec 2026, 10:42, Taylor Chen <taylor@x.com> wrote:" + the earlier email, like Gmail. */
export function quoteBlock(m: AnsweredMessage) {
  const when = new Date(m.sentAt).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
  const who = `${m.from.name ? `${m.from.name} ` : ''}<${m.from.email}>`;
  const earlier = m.html
    ? sanitizeReceivedHtml(m.html)
    : `<div style="white-space:pre-wrap">${escapeHtml(m.text)}</div>`;
  return {
    html:
      `<br><div class="gmail_quote"><div dir="ltr" class="gmail_attr">On ${escapeHtml(when)} UTC, ${escapeHtml(who)} wrote:<br></div>` +
      `<blockquote class="gmail_quote" style="margin:0 0 0 .8ex;border-left:1px #ccc solid;padding-left:1ex">${earlier}</blockquote></div>`,
    text: `\n\nOn ${when} UTC, ${who} wrote:\n${(m.text || htmlToText(m.html))
      .split('\n')
      .map(l => `> ${l}`)
      .join('\n')}`,
  };
}

/** Sends through Gmail and copies the result into the CRM. Returns the CRM conversation id. */
export async function sendThroughGmail(
  ctx: MailSyncContext,
  input: {
    mailbox: Pick<Mailbox, 'id' | 'address' | 'displayName'>;
    to: EmailAddress[];
    cc: EmailAddress[];
    bcc?: EmailAddress[];
    subject: string;
    /** Already cleaned editor HTML. */
    html: string;
    answering?: AnsweredMessage | null;
    /** Gmail's thread id in the sending mailbox, when it holds the conversation. */
    gmailThreadId?: string | null;
    attachments: OutgoingAttachment[];
    sentBy: string;
  },
): Promise<string> {
  const quote = input.answering ? quoteBlock(input.answering) : null;
  const html = `<div dir="ltr">${input.html}</div>${quote?.html ?? ''}`;
  const text = htmlToText(input.html) + (quote?.text ?? '');
  const mime = buildMime({
    from: { name: input.mailbox.displayName, email: input.mailbox.address },
    to: input.to,
    cc: input.cc,
    bcc: input.bcc ?? [],
    subject: input.subject,
    html,
    text,
    inReplyTo: input.answering?.internetMessageId ?? null,
    references: input.answering
      ? [...input.answering.references, input.answering.internetMessageId]
      : [],
    attachments: input.attachments.map(a => ({
      filename: a.filename,
      mimeType: a.mimeType,
      content: Buffer.from(a.data, 'base64'),
    })),
  });

  const token = await ctx.auth.accessToken(ctx.vercelOidcToken, input.mailbox.address, [
    GOOGLE_SCOPES.gmail,
  ]);
  const gmail = gmailClient(token, ctx.fetchImpl);
  const sent = await gmail.send(toGmailRaw(mime), input.gmailThreadId ?? undefined);

  // Copy the conversation back in (it now includes the sent email) and credit the sender.
  const thread = await gmail.getThread(sent.threadId);
  const messages = (thread?.messages ?? [])
    .filter(m => !isHidden(m))
    .map(m => toIngestMessage(m, input.mailbox.address));
  const crmThreadId = check(
    await ctx.db.rpc('ingest_gmail_thread', {
      p_mailbox: input.mailbox.id,
      p_gmail_thread_id: sent.threadId,
      p_messages: messages,
    }),
  ) as string;
  const source = check(
    await ctx.db
      .from('email_message_sources')
      .select('message_id')
      .eq('mailbox_id', input.mailbox.id)
      .eq('gmail_message_id', sent.id)
      .maybeSingle(),
  ) as { message_id: string } | null;
  if (source) {
    // What was sent is known exactly: store it so it shows without another Gmail call.
    check(
      await ctx.db
        .from('email_messages')
        .update({ sent_by: input.sentBy, body_html: html, body_text: text, body_loaded: true })
        .eq('id', source.message_id),
    );
  }
  return crmThreadId;
}

/** The answered message's headers, and the sending mailbox's Gmail thread id, if any. */
export async function replyContext(
  db: SupabaseClient,
  threadId: string,
  mailboxId: string,
): Promise<{ answering: AnsweredMessage | null; gmailThreadId: string | null }> {
  const [messages, source] = await Promise.all([
    db
      .from('email_messages')
      .select(
        'internet_message_id, references_ids, from_name, from_address, sent_at, body_html, body_text',
      )
      .eq('thread_id', threadId)
      .order('sent_at', { ascending: false })
      .limit(1),
    db
      .from('email_thread_sources')
      .select('gmail_thread_id')
      .eq('thread_id', threadId)
      .eq('mailbox_id', mailboxId)
      .limit(1),
  ]);
  const last = ((check(messages) ?? []) as Record<string, string & string[]>[])[0];
  const gmailThread = ((check(source) ?? []) as { gmail_thread_id: string }[])[0];
  return {
    answering: last
      ? {
          internetMessageId: last.internet_message_id,
          references: last.references_ids ?? [],
          from: { name: last.from_name ?? '', email: last.from_address },
          sentAt: last.sent_at,
          html: last.body_html ?? '',
          text: last.body_text ?? '',
        }
      : null,
    gmailThreadId: gmailThread?.gmail_thread_id ?? null,
  };
}

function findPart(part: GmailPart | undefined, partId: string): GmailPart | null {
  if (!part) return null;
  if (part.partId === partId) return part;
  for (const child of part.parts ?? []) {
    const found = findPart(child, partId);
    if (found) return found;
  }
  return null;
}

/** An attachment's bytes, fetched from Gmail through the mailbox that holds it. */
export async function fetchAttachment(
  ctx: MailSyncContext,
  where: { mailboxAddress: string; gmailMessageId: string; partId: string },
): Promise<Buffer | null> {
  const token = await ctx.auth.accessToken(ctx.vercelOidcToken, where.mailboxAddress, [
    GOOGLE_SCOPES.gmail,
  ]);
  const gmail = gmailClient(token, ctx.fetchImpl);
  const message = await gmail.getMessage(where.gmailMessageId);
  const part = findPart(message?.payload, where.partId);
  if (!part) return null;
  const decode = (data: string) =>
    Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (part.body?.data) return decode(part.body.data);
  if (!part.body?.attachmentId) return null;
  const body = await gmail.getAttachment(where.gmailMessageId, part.body.attachmentId);
  return body ? decode(body.data) : null;
}
