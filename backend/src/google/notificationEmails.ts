/**
 * Email alerts for CRM notifications.
 *
 * Every few minutes (Vercel cron) each person gets ONE email listing their new notifications
 * that are still unread in the CRM. It is put straight into their own Gmail inbox with the
 * existing Google connection (Gmail "insert"): nothing is sent over the internet, so there is no
 * extra account, no spam filtering, and nothing in anyone's Sent folder. The mail sync
 * recognises the alert header and keeps these out of the CRM's Inbox.
 *
 * Skipped (and not retried): people who turned alerts off in Settings, and anyone without a
 * connected mailbox of their own (they haven't signed in yet, or their domain isn't connected).
 * People whose Gmail an Admin keeps out of the CRM (0015) still get alerts: the alert is only
 * added to their inbox, nothing is read from it.
 */
import { emailDomain, type NoticeType } from '@dabaran/shared';
import { GOOGLE_SCOPES } from './auth';
import { ALERT_HEADER, gmailClient } from './gmail';
import { buildMime, toGmailRaw } from './mime';
import type { MailSyncContext } from './mailSync';

/** Give people a minute to see it in the CRM first. */
const MIN_AGE_MS = 60_000;
/** Older unhandled notifications (e.g. while alerts were broken) are never emailed. */
const MAX_AGE_MS = 24 * 3_600_000;
const BATCH = 500;

export interface AlertNotice {
  id: string;
  type: NoticeType;
  title: string;
  message: string;
  createdAt: string;
}

export interface AlertRecipient {
  name: string;
  email: string;
}

export interface AlertRunResult {
  /** People who got an email. */
  emailed: number;
  /** Notifications not emailed on purpose (alerts off, no connected mailbox). */
  skipped: number;
  /** People whose email failed; their notifications are tried again next run. */
  failed: number;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** Opens the CRM on that notification (the app reads ?notice=). */
export const noticeLink = (appUrl: string, noticeId: string) =>
  appUrl ? `${appUrl.replace(/\/+$/, '')}/?notice=${encodeURIComponent(noticeId)}` : '';

/** The alert email: subject, HTML and plain text. Pure, so it's easy to test. */
export function buildAlertEmail(
  recipient: AlertRecipient,
  notices: AlertNotice[],
  appUrl: string,
): { subject: string; html: string; text: string } {
  const first = notices[0];
  const subject =
    notices.length === 1
      ? clip(`${first.title}: ${first.message}`, 120)
      : `${notices.length} new notifications in Dabaran CRM`;
  const firstName = recipient.name.trim().split(/\s+/)[0] || 'there';
  const home = appUrl.replace(/\/+$/, '');

  const items = notices.map(n => {
    const link = noticeLink(appUrl, n.id);
    return {
      html: `<tr><td style="padding:14px 0;border-top:1px solid #eef1f6">
<div style="font-size:14px;font-weight:700;color:#1c2840">${escapeHtml(n.title)}</div>
<div style="font-size:13px;line-height:1.5;color:#4d5a70;margin-top:3px">${escapeHtml(n.message)}</div>
${link ? `<a href="${escapeHtml(link)}" style="display:inline-block;margin-top:8px;font-size:13px;font-weight:700;color:#6655e8;text-decoration:none">Open in the CRM →</a>` : ''}
</td></tr>`,
      text: `• ${n.title}\n  ${n.message}${link ? `\n  ${link}` : ''}`,
    };
  });

  const intro =
    notices.length === 1
      ? 'You have a new notification in the Dabaran CRM.'
      : `You have ${notices.length} new notifications in the Dabaran CRM.`;
  const footer =
    'You get these because email alerts are on in your CRM Settings. Turn them off there. ' +
    "This message was added by the CRM; replies aren't read.";

  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:8px 4px;color:#1c2840">
<div style="font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#6655e8">Dabaran CRM</div>
<p style="font-size:15px;margin:14px 0 6px">Hi ${escapeHtml(firstName)},</p>
<p style="font-size:14px;margin:0 0 8px;color:#4d5a70">${intro}</p>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse">${items.map(i => i.html).join('')}</table>
${home ? `<p style="margin:18px 0 0"><a href="${escapeHtml(home)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#6655e8;color:#ffffff;font-size:13px;font-weight:700;text-decoration:none">Open the CRM</a></p>` : ''}
<p style="font-size:11px;line-height:1.5;color:#8894a7;margin:22px 0 0">${footer}</p>
</div>`;

  const text = [
    `Hi ${firstName},`,
    '',
    intro,
    '',
    ...items.map(i => i.text),
    '',
    ...(home ? [`Open the CRM: ${home}`, ''] : []),
    footer,
  ].join('\n');

  return { subject, html, text };
}

type Row = Record<string, any>;

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

/** One run: emails everyone who has something new, until the time budget runs out. */
export async function deliverNotificationEmails(
  ctx: MailSyncContext,
  appUrl: string,
  now = Date.now(),
): Promise<AlertRunResult> {
  const result: AlertRunResult = { emailed: 0, skipped: 0, failed: 0 };
  const rows = check(
    await ctx.db
      .from('notifications')
      .select(
        'id, recipient_id, type, title, message, created_at, profiles(email, display_name, email_alerts, is_active)',
      )
      .is('emailed_at', null)
      .is('read_at', null)
      .is('resolved_at', null)
      .gte('created_at', new Date(now - MAX_AGE_MS).toISOString())
      .lte('created_at', new Date(now - MIN_AGE_MS).toISOString())
      .order('created_at', { ascending: true })
      .limit(BATCH),
  ) as Row[];
  if (!rows.length) return result;

  const byPerson = new Map<string, Row[]>();
  for (const r of rows) byPerson.set(r.recipient_id, [...(byPerson.get(r.recipient_id) ?? []), r]);

  // Their own connected mailbox: the alert goes into it.
  const boxes = check(
    await ctx.db
      .from('mailboxes')
      .select('owner_id, address')
      .eq('kind', 'personal')
      .eq('connection_status', 'connected')
      .in('owner_id', [...byPerson.keys()]),
  ) as Row[];
  const mailboxOf = new Map(boxes.map(b => [b.owner_id as string, b.address as string]));
  // Their mail isn't imported, but alerts can still go into their inbox.
  const exclusions = await ctx.db.from('mail_import_exclusions').select('email');
  const excluded = new Set(((exclusions.data ?? []) as Row[]).map(r => r.email as string));

  for (const [personId, list] of byPerson) {
    if (Date.now() > ctx.deadline) break;
    // Claim first, so two overlapping runs never email the same notification twice.
    const claimed = check(
      await ctx.db
        .from('notifications')
        .update({ emailed_at: new Date().toISOString() })
        .in(
          'id',
          list.map(r => r.id),
        )
        .is('emailed_at', null)
        .select('id'),
    ) as Row[];
    const ids = new Set(claimed.map(r => r.id as string));
    const notices = list.filter(r => ids.has(r.id));
    if (!notices.length) continue;

    const profile = (
      Array.isArray(notices[0].profiles) ? notices[0].profiles[0] : notices[0].profiles
    ) as Row | null;
    const address =
      mailboxOf.get(personId) ??
      (profile?.email && excluded.has(profile.email) ? (profile.email as string) : undefined);
    if (!profile || !profile.is_active || profile.email_alerts === false || !address) {
      result.skipped += notices.length;
      continue;
    }

    try {
      const email = buildAlertEmail(
        { name: profile.display_name || '', email: address },
        notices.map(r => ({
          id: r.id,
          type: r.type,
          title: r.title,
          message: r.message,
          createdAt: r.created_at,
        })),
        appUrl,
      );
      const mime = buildMime({
        from: { name: 'Dabaran CRM', email: `no-reply@${emailDomain(address)}` },
        to: [{ name: profile.display_name || '', email: address }],
        cc: [],
        subject: email.subject,
        html: email.html,
        text: email.text,
        extraHeaders: { [ALERT_HEADER]: 'notification' },
      });
      const token = await ctx.auth.accessToken(ctx.vercelOidcToken, address, [GOOGLE_SCOPES.gmail]);
      await gmailClient(token, ctx.fetchImpl).insert(toGmailRaw(mime), ['INBOX', 'UNREAD']);
      result.emailed++;
    } catch (e) {
      // Put them back so the next run tries again (until they're a day old).
      console.error(`Notification email to ${address} failed`, e instanceof Error ? e.message : e);
      await ctx.db
        .from('notifications')
        .update({ emailed_at: null })
        .in('id', [...ids]);
      result.failed++;
    }
  }
  return result;
}
