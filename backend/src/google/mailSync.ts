/**
 * Gmail → shared inbox sync. Server-only (Supabase secret key + domain-wide delegation).
 *
 * Each mailbox goes through:
 *   1. first import: conversations from the last IMPORT_DAYS, page by page. The page bookmark
 *      is saved as it goes, so a run that runs out of time continues next time;
 *   2. after that: only what changed since Gmail's history id (new mail, deletions, read
 *      state), plus telling Gmail about conversations read in the CRM.
 * Every run stops at its deadline (Vercel functions are short-lived) and is safe to repeat.
 *
 * Bodies aren't imported (database size). loadBodies() fetches them when a conversation is
 * first opened.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { emailDomain } from '@dabaran/shared';
import { GOOGLE_SCOPES, GoogleAuthError, type GoogleAuth } from './auth';
import {
  extractBody,
  gmailClient,
  HistoryExpiredError,
  isHidden,
  toIngestMessage,
  type GmailClient,
} from './gmail';

/** How far back the first import goes (decided with the business: one year). */
export const IMPORT_DAYS = 365;
/**
 * What the import brings in: the last year, Spam and Trash included (they're folders), but not
 * chats or Gmail's Promotions / Social tabs.
 */
export const IMPORT_QUERY = `newer_than:${IMPORT_DAYS}d -in:chats -category:promotions -category:social`;
/** Conversations fetched at once per mailbox (Gmail allows ~25/second per user). */
const PER_MAILBOX = 5;
/** Mailboxes synced side by side. */
const MAILBOXES_AT_ONCE = 3;

export interface MailboxRow {
  id: string;
  address: string;
  display_name: string;
  kind: 'personal' | 'shared';
  connection_status: string;
  gmail_history_id: string | null;
  import_page_token: string | null;
  import_started_at: string | null;
  import_done_at: string | null;
  imported_threads: number;
  last_synced_at: string | null;
  sync_error: string | null;
}

export interface MailSyncContext {
  auth: GoogleAuth;
  vercelOidcToken: string | undefined;
  db: SupabaseClient;
  /** Date.now() value to stop by. */
  deadline: number;
  fetchImpl?: typeof fetch;
}

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

const timeLeft = (ctx: MailSyncContext) => ctx.deadline - Date.now();

/** Runs `work` over `items`, `limit` at a time, until the deadline. Returns how many finished. */
async function pool<T>(
  ctx: MailSyncContext,
  items: T[],
  limit: number,
  work: (item: T) => Promise<void>,
): Promise<number> {
  let next = 0;
  let done = 0;
  const worker = async () => {
    // One conversation can take a few seconds (Gmail + database); stop starting new ones early.
    while (next < items.length && timeLeft(ctx) > 10_000) {
      const item = items[next++];
      await work(item);
      done++;
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return done;
}

async function updateMailbox(ctx: MailSyncContext, id: string, changes: Partial<MailboxRow>) {
  check(await ctx.db.from('mailboxes').update(changes).eq('id', id));
}

/** Copies one Gmail conversation into the CRM; drafts and chats are left out (removed). */
export async function ingestThread(
  ctx: MailSyncContext,
  gmail: GmailClient,
  box: MailboxRow,
  threadId: string,
) {
  const thread = await gmail.getThread(threadId);
  const messages = thread?.messages ?? [];
  const hidden = messages.filter(isHidden).map(m => m.id);
  const visible = messages.filter(m => !isHidden(m)).map(m => toIngestMessage(m, box.address));
  if (visible.length) {
    check(
      await ctx.db.rpc('ingest_gmail_thread', {
        p_mailbox: box.id,
        p_gmail_thread_id: threadId,
        p_messages: visible,
      }),
    );
  }
  if (hidden.length) {
    check(await ctx.db.rpc('remove_gmail_messages', { p_mailbox: box.id, p_gmail_ids: hidden }));
  }
}

/** First import, page by page. Returns true when the whole year is in. */
async function importMailbox(ctx: MailSyncContext, gmail: GmailClient, box: MailboxRow) {
  if (!box.import_started_at) {
    // Remember where Gmail's history is now: changes during the import are caught up after it.
    const { historyId } = await gmail.profile();
    box.gmail_history_id = historyId;
    box.import_started_at = new Date().toISOString();
    await updateMailbox(ctx, box.id, {
      gmail_history_id: historyId,
      import_started_at: box.import_started_at,
      imported_threads: 0,
    });
  }
  while (timeLeft(ctx) > 15_000) {
    const page = await gmail.listThreads(IMPORT_QUERY, box.import_page_token ?? undefined);
    const ids = (page.threads ?? []).map(t => t.id);
    const done = await pool(ctx, ids, PER_MAILBOX, id => ingestThread(ctx, gmail, box, id));
    // Ran out of time mid-page: keep the same bookmark, the page is simply redone next time.
    if (done < ids.length) return false;
    box.imported_threads += ids.length;
    box.import_page_token = page.nextPageToken ?? null;
    if (!page.nextPageToken) {
      box.import_done_at = new Date().toISOString();
      await updateMailbox(ctx, box.id, {
        import_page_token: null,
        import_done_at: box.import_done_at,
        imported_threads: box.imported_threads,
      });
      return true;
    }
    await updateMailbox(ctx, box.id, {
      import_page_token: box.import_page_token,
      imported_threads: box.imported_threads,
    });
  }
  return false;
}

/** Everything that changed since the saved history id. Returns true when caught up. */
async function catchUp(ctx: MailSyncContext, gmail: GmailClient, box: MailboxRow) {
  const threads = new Set<string>();
  const deleted = new Set<string>();
  let pageToken: string | undefined;
  let latest = box.gmail_history_id!;
  do {
    const page = await gmail.history(box.gmail_history_id!, pageToken);
    for (const h of page.history ?? []) {
      for (const x of [
        ...(h.messagesAdded ?? []),
        ...(h.labelsAdded ?? []),
        ...(h.labelsRemoved ?? []),
      ]) {
        threads.add(x.message.threadId);
      }
      for (const x of h.messagesDeleted ?? []) deleted.add(x.message.id);
    }
    latest = page.historyId ?? latest;
    pageToken = page.nextPageToken;
  } while (pageToken && timeLeft(ctx) > 15_000);
  if (pageToken) return false; // try again next run, from the same history id

  if (deleted.size) {
    check(
      await ctx.db.rpc('remove_gmail_messages', { p_mailbox: box.id, p_gmail_ids: [...deleted] }),
    );
  }
  const ids = [...threads];
  const done = await pool(ctx, ids, PER_MAILBOX, id => ingestThread(ctx, gmail, box, id));
  if (done < ids.length) return false;
  box.gmail_history_id = latest;
  await updateMailbox(ctx, box.id, { gmail_history_id: latest });
  return true;
}

/** Tells Gmail about conversations read in the CRM. */
async function pushReads(ctx: MailSyncContext, gmail: GmailClient, box: MailboxRow) {
  const rows = (check(
    await ctx.db
      .from('email_message_sources')
      .select('gmail_message_id')
      .eq('mailbox_id', box.id)
      .eq('needs_gmail_update', true)
      .limit(1000),
  ) ?? []) as { gmail_message_id: string }[];
  if (!rows.length) return;
  const ids = rows.map(r => r.gmail_message_id);
  await gmail.markRead(ids);
  check(
    await ctx.db
      .from('email_message_sources')
      .update({ needs_gmail_update: false })
      .eq('mailbox_id', box.id)
      .in('gmail_message_id', ids),
  );
}

/** One mailbox, as far as time allows. Returns true when it's fully up to date. */
export async function syncMailbox(ctx: MailSyncContext, box: MailboxRow): Promise<boolean> {
  try {
    const token = await ctx.auth.accessToken(ctx.vercelOidcToken, box.address, [
      GOOGLE_SCOPES.gmail,
    ]);
    const gmail = gmailClient(token, ctx.fetchImpl);
    let upToDate: boolean;
    if (!box.import_done_at) {
      upToDate = await importMailbox(ctx, gmail, box);
    } else {
      try {
        upToDate = await catchUp(ctx, gmail, box);
      } catch (e) {
        if (!(e instanceof HistoryExpiredError)) throw e;
        // Gmail keeps about a week of history. Re-import; existing mail is simply re-confirmed.
        Object.assign(box, {
          import_started_at: null,
          import_done_at: null,
          import_page_token: null,
        });
        await updateMailbox(ctx, box.id, {
          import_started_at: null,
          import_done_at: null,
          import_page_token: null,
        });
        upToDate = await importMailbox(ctx, gmail, box);
      }
    }
    if (timeLeft(ctx) > 8_000) await pushReads(ctx, gmail, box);
    await updateMailbox(ctx, box.id, {
      last_synced_at: new Date().toISOString(),
      sync_error: null,
      connection_status: 'connected',
    });
    return upToDate;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await updateMailbox(ctx, box.id, {
      sync_error: message.slice(0, 500),
      // The account itself is the problem (deleted, not in the delegation…): stop trying.
      ...(e instanceof GoogleAuthError && e.step === 'token' ? { connection_status: 'error' } : {}),
    }).catch(() => undefined);
    return false;
  }
}

/** Connects the mailboxes of everyone in a CRM group for each synced Workspace domain. */
export async function ensureStaffMailboxes(db: SupabaseClient, directoryAdmins: string[]) {
  for (const domain of new Set(directoryAdmins.map(emailDomain))) {
    check(await db.rpc('ensure_staff_mailboxes', { p_domain: domain }));
  }
}

/**
 * Syncs connected mailboxes until the deadline: unfinished imports first, then the ones
 * synced longest ago. `only` limits it to some mailbox ids (e.g. those a person can read).
 * Returns whether any mailbox still has work left.
 */
export async function runMailSync(
  ctx: MailSyncContext,
  options: { only?: string[]; retryFailed?: boolean; kinds?: MailboxRow['kind'][] } = {},
) {
  const { only, retryFailed = false, kinds } = options;
  let query = ctx.db.from('mailboxes').select('*').neq('connection_status', 'disconnected');
  if (only) query = query.in('id', only.length ? only : ['00000000-0000-0000-0000-000000000000']);
  if (kinds) query = query.in('kind', kinds);
  const boxes = ((check(await query) ?? []) as MailboxRow[])
    .filter(b => retryFailed || b.connection_status !== 'error')
    .sort(
      (a, b) =>
        Number(Boolean(a.import_done_at)) - Number(Boolean(b.import_done_at)) ||
        (a.last_synced_at ?? '').localeCompare(b.last_synced_at ?? ''),
    );
  let remaining = false;
  let next = 0;
  const worker = async () => {
    while (next < boxes.length && timeLeft(ctx) > 15_000) {
      if (!(await syncMailbox(ctx, boxes[next++]))) remaining = true;
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAILBOXES_AT_ONCE, boxes.length) }, worker));
  return { remaining: remaining || next < boxes.length };
}

/**
 * Bodies for a conversation's messages that don't have one yet, fetched from Gmail through
 * any mailbox that holds a copy. Call only after the person has been allowed to read it.
 */
export async function loadBodies(ctx: MailSyncContext, threadId: string) {
  const rows = (check(
    await ctx.db
      .from('email_messages')
      .select('id, email_message_sources(gmail_message_id, mailboxes(address))')
      .eq('thread_id', threadId)
      .eq('body_loaded', false),
  ) ?? []) as unknown as {
    id: string;
    // One mailbox per source; the client library sometimes types it as a list.
    email_message_sources: {
      gmail_message_id: string;
      mailboxes: { address: string } | { address: string }[] | null;
    }[];
  }[];
  if (!rows.length) return 0;

  const bodies: { message_id: string; body_html: string; body_text: string }[] = [];
  await pool(ctx, rows, 4, async row => {
    for (const source of row.email_message_sources) {
      const box = Array.isArray(source.mailboxes) ? source.mailboxes[0] : source.mailboxes;
      const address = box?.address;
      if (!address) continue;
      try {
        const token = await ctx.auth.accessToken(ctx.vercelOidcToken, address, [
          GOOGLE_SCOPES.gmail,
        ]);
        const message = await gmailClient(token, ctx.fetchImpl).getMessage(source.gmail_message_id);
        if (!message) continue;
        const { html, text } = extractBody(message);
        // Very large newsletters: keep the text only, to protect the database.
        const keepHtml = html.length <= 1_000_000 ? html : '';
        bodies.push({ message_id: row.id, body_html: keepHtml, body_text: text.slice(0, 200_000) });
        return;
      } catch {
        // try the next mailbox that has a copy
      }
    }
  });
  if (bodies.length) check(await ctx.db.rpc('store_email_bodies', { p_bodies: bodies }));
  return bodies.length;
}
