/**
 * Conversation actions from the CRM (archive, delete, spam, star, mark unread…), applied in
 * Gmail to each of the person's OWN copies (mailboxes they own or were given), then copied
 * back so the CRM shows Gmail's real result straight away. Other people's copies of the same
 * email are never touched.
 */
import { ACTION_LABELS, type Mailbox, type ThreadAction } from '@dabaran/shared';
import { HttpError } from '../http/errors';
import { GOOGLE_SCOPES } from './auth';
import { gmailClient, isHidden } from './gmail';
import { ingestThread, type MailboxRow, type MailSyncContext } from './mailSync';

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export async function applyThreadAction(
  ctx: MailSyncContext,
  input: { threadId: string; action: ThreadAction; myMailboxes: Mailbox[] },
) {
  const mine = input.myMailboxes.filter(m => m.canRead && m.status !== 'disconnected');
  const sources = (check(
    await ctx.db
      .from('email_thread_sources')
      .select('gmail_thread_id, mailbox_id')
      .eq('thread_id', input.threadId)
      .in(
        'mailbox_id',
        mine.length ? mine.map(m => m.id) : ['00000000-0000-0000-0000-000000000000'],
      ),
  ) ?? []) as { gmail_thread_id: string; mailbox_id: string }[];
  if (!sources.length) {
    throw new HttpError(
      400,
      "This conversation isn't in your mailbox, so it can't be changed here",
    );
  }

  for (const source of sources) {
    const box = mine.find(m => m.id === source.mailbox_id)!;
    const token = await ctx.auth.accessToken(ctx.vercelOidcToken, box.address, [
      GOOGLE_SCOPES.gmail,
    ]);
    const gmail = gmailClient(token, ctx.fetchImpl);
    const id = source.gmail_thread_id;

    if (input.action === 'trash') await gmail.trashThread(id);
    else if (input.action === 'untrash') await gmail.untrashThread(id);
    else if (input.action === 'unread') {
      // Like Gmail: the latest message becomes unread. A pending "read" for Gmail is cancelled.
      const thread = await gmail.getThread(id);
      const latest = (thread?.messages ?? []).filter(m => !isHidden(m)).pop();
      if (!latest) continue;
      check(
        await ctx.db
          .from('email_message_sources')
          .update({ needs_gmail_update: false })
          .eq('mailbox_id', box.id)
          .eq('gmail_message_id', latest.id),
      );
      await gmail.modifyMessage(latest.id, ['UNREAD'], []);
    } else {
      const { add, remove } = ACTION_LABELS[input.action];
      await gmail.modifyThread(id, add, remove);
    }

    // Copy Gmail's real result back (labels, read state).
    await ingestThread(ctx, gmail, { id: box.id, address: box.address } as MailboxRow, id);
  }
}
