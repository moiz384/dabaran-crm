/**
 * Illustrative email for DEMO_MODE's shared inbox (Figma W24–W26).
 * People, companies and addresses are fictional; times are relative to when the demo starts.
 */
import type { EmailAddress, EmailMessage, EmailTag, Mailbox } from '@dabaran/shared';

/** A mailbox plus who may use it (live mode keeps this in mailbox_permissions). */
export interface DemoMailbox extends Omit<Mailbox, 'canRead' | 'canSend'> {
  ownerId: string | null;
  readers: string[];
  senders: string[];
}

export interface DemoThread {
  id: string;
  projectId: string | null;
  clientId: string | null;
  linkSource: 'auto' | 'manual' | null;
  mailboxIds: string[];
  unread: boolean;
  /** Gmail labels on the mailboxes' copies (decide the folders). */
  labels: string[];
  assignedTo: string | null;
  assignedBy: string | null;
  assignedAt: string | null;
  tagIds: string[];
}

/** Threads in the seed list: assignment and tags are optional there. */
type SeedThread = Omit<DemoThread, 'assignedTo' | 'assignedBy' | 'assignedAt' | 'tagIds'> &
  Partial<DemoThread>;
const thread = (t: SeedThread): DemoThread => ({
  assignedTo: null,
  assignedBy: null,
  assignedAt: null,
  tagIds: [],
  ...t,
});

export interface DemoMail {
  mailboxes: DemoMailbox[];
  threads: DemoThread[];
  /** Every message of every thread. */
  messages: EmailMessage[];
  /** Company-wide conversation tags (live: email_tags). */
  tags: EmailTag[];
}

/** The starting set of tags (same as 0012_email_triage.sql). */
export const STARTING_TAGS: EmailTag[] = [
  { id: 'tag-urgent', name: 'Urgent', color: 'red', createdBy: null },
  { id: 'tag-reply', name: 'Needs reply', color: 'blue', createdBy: null },
  { id: 'tag-waiting', name: 'Waiting on client', color: 'amber', createdBy: null },
  { id: 'tag-follow', name: 'Follow up', color: 'violet', createdBy: null },
  { id: 'tag-invoice', name: 'Invoice', color: 'green', createdBy: null },
];

const MANAGERS = ['senior-1', 'senior-2', 'pm-1', 'pm-2', 'pm-3', 'pm-4'];
const PRODUCTION = ['prod-1', 'prod-2'];

const addr = (name: string, email: string): EmailAddress => ({ name, email });
const PROJECTS = addr('Dabaran Projects', 'projects@dabaran.example');
const NADIA = addr('Nadia Khan', 'nadia@dabaran.example');
const OPS = addr('Kinetic Flow Ops', 'ops@kinetic-flow.example');

/** A simple branded signature, as real client email often has. */
const signature = (name: string, title: string, company: string, color: string) => `
<table cellpadding="0" cellspacing="0" style="margin-top:18px;border-top:2px solid ${color};padding-top:10px;font-family:Arial,sans-serif">
  <tr><td style="font-size:14px;font-weight:bold;color:#1f2433">${name}</td></tr>
  <tr><td style="font-size:12px;color:#6b7280">${title} · <span style="color:${color};font-weight:bold">${company}</span></td></tr>
</table>`;

export function seedMail(now = Date.now()): DemoMail {
  const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
  let n = 0;
  const msg = (
    threadId: string,
    hoursAgo: number,
    from: EmailAddress,
    to: EmailAddress[],
    subject: string,
    html: string,
    extra: Partial<EmailMessage> = {},
  ): EmailMessage => ({
    id: `msg-${++n}`,
    threadId,
    from,
    to,
    cc: [],
    bcc: [],
    subject,
    sentAt: ago(hoursAgo),
    html,
    text: '',
    direction: from === PROJECTS ? 'outbound' : 'inbound',
    sentById: null,
    attachments: [],
    ...extra,
  });

  const taylor = addr('Taylor Chen', 'taylor@paramountlimo.example');
  const morgan = addr('Morgan Lee', 'morgan@northstarstudio.example');
  const casey = addr('Casey Brown', 'casey@bluepeak.example');
  const jordan = addr('Jordan Reyes', 'jordan@freshbakes.example');
  const priya = addr('Priya Nair', 'priya@brightlane.example');
  const dana = addr('Dana Ortiz', 'dana@summitpartners.example');
  const bilal = addr('Bilal Qureshi', 'bilal@kinetic-flow.example');

  return {
    tags: STARTING_TAGS.map(t => ({ ...t })),
    mailboxes: [
      {
        id: 'mb-projects',
        address: PROJECTS.email,
        displayName: PROJECTS.name,
        kind: 'shared',
        status: 'connected',
        canEmailClients: true,
        lastSyncedAt: ago(0.1),
        ownerId: null,
        readers: ['admin-1', ...MANAGERS],
        senders: ['admin-1', ...MANAGERS],
      },
      {
        id: 'mb-alex',
        address: 'alex@dabaran.example',
        displayName: 'Alex Smith',
        kind: 'personal',
        status: 'connected',
        canEmailClients: true,
        lastSyncedAt: ago(0.1),
        ownerId: 'admin-1',
        readers: [],
        senders: [],
      },
      {
        id: 'mb-nadia',
        address: NADIA.email,
        displayName: NADIA.name,
        kind: 'personal',
        status: 'connected',
        canEmailClients: true,
        lastSyncedAt: ago(0.1),
        ownerId: 'senior-1',
        readers: [],
        senders: [],
      },
      {
        id: 'mb-ops',
        address: OPS.email,
        displayName: OPS.name,
        kind: 'shared',
        status: 'connected',
        canEmailClients: false,
        lastSyncedAt: ago(0.1),
        ownerId: null,
        readers: PRODUCTION,
        senders: ['admin-1', ...PRODUCTION],
      },
    ],
    threads: [
      thread({
        id: 'thread-1',
        projectId: 'project-1',
        clientId: 'client-1',
        linkSource: 'auto',
        mailboxIds: ['mb-projects'],
        unread: true,
        labels: ['INBOX', 'SENT'],
        assignedTo: 'pm-1',
        assignedBy: 'senior-1',
        assignedAt: ago(2),
        tagIds: ['tag-reply'],
      }),
      thread({
        id: 'thread-2',
        projectId: 'project-2',
        clientId: 'client-2',
        linkSource: 'auto',
        mailboxIds: ['mb-projects', 'mb-nadia'],
        unread: false,
        labels: ['INBOX', 'STARRED'],
        tagIds: ['tag-waiting'],
      }),
      thread({
        id: 'thread-3',
        projectId: 'project-3',
        clientId: 'client-3',
        linkSource: 'manual',
        mailboxIds: ['mb-projects'],
        unread: false,
        labels: ['INBOX'],
      }),
      thread({
        id: 'thread-4',
        projectId: null,
        clientId: null,
        linkSource: null,
        mailboxIds: ['mb-projects'],
        unread: true,
        labels: ['INBOX'],
      }),
      thread({
        id: 'thread-5',
        projectId: null,
        clientId: null,
        linkSource: null,
        mailboxIds: ['mb-nadia'],
        unread: false,
        labels: ['INBOX'],
      }),
      thread({
        id: 'thread-6',
        projectId: 'project-4',
        clientId: 'client-4',
        linkSource: 'auto',
        mailboxIds: ['mb-projects'],
        unread: false,
        labels: ['INBOX', 'SENT'],
      }),
      thread({
        id: 'thread-7',
        projectId: null,
        clientId: null,
        linkSource: null,
        mailboxIds: ['mb-ops'],
        unread: true,
        labels: ['INBOX'],
      }),
      thread({
        id: 'thread-8',
        projectId: null,
        clientId: null,
        linkSource: null,
        mailboxIds: ['mb-projects'],
        unread: false,
        labels: ['SPAM'],
      }),
      thread({
        id: 'thread-9',
        projectId: null,
        clientId: null,
        linkSource: null,
        mailboxIds: ['mb-projects'],
        unread: false,
        labels: ['TRASH'],
      }),
      thread({
        id: 'thread-10',
        projectId: 'project-5',
        clientId: 'client-5',
        linkSource: 'manual',
        mailboxIds: ['mb-projects'],
        unread: false,
        labels: ['SENT'],
      }),
    ],
    messages: [
      // ── Paramount · PPC: our update, then the client's question ──
      msg(
        'thread-1',
        30,
        PROJECTS,
        [taylor],
        'Campaign delivery update',
        `<p>Hi Taylor,</p>
<p>Quick update on the PPC campaign: conversion tracking is live and the first
<b>reporting pack</b> is planned for <b>Thursday</b>.</p>
<p>Best,<br>Ayra Khan<br><span style="color:#6b7280">Project Manager, Dabaran</span></p>`,
        { sentById: 'pm-1' },
      ),
      msg(
        'thread-1',
        2,
        taylor,
        [PROJECTS],
        'Re: Campaign delivery update',
        `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2433">
<p>Hi team,</p>
<p>Can you confirm the revised delivery time for the PPC campaign reporting pack?
We would like to review it before the client meeting.</p>
<p>Thanks, Taylor</p>
${signature('Taylor Chen', 'Marketing Lead', 'Paramount Limo', '#0f766e')}
<blockquote style="margin:16px 0 0;padding-left:10px;border-left:2px solid #d1d5db;color:#6b7280">
On Tuesday, Dabaran Projects wrote:<br>Quick update on the PPC campaign: conversion tracking is live…
</blockquote>
</div>`,
      ),

      // ── Northstar · Website: formatted feedback with an attachment, in two mailboxes ──
      msg(
        'thread-2',
        5,
        morgan,
        [PROJECTS],
        'Client review feedback',
        `<div style="font-family:Georgia,serif;font-size:15px;line-height:1.6;color:#222">
<p>Hello Dabaran team,</p>
<p>We reviewed the latest version of the homepage. Overall it's a <strong>big step forward</strong>.
A few notes before sign-off:</p>
<ol>
  <li><b>Hero:</b> the headline wraps awkwardly on mobile.</li>
  <li><b>Case studies:</b> please use the new photography from the shared folder.</li>
  <li><b>Footer:</b> add the <a href="https://northstarstudio.example/privacy">privacy policy</a> link.</li>
</ol>
<table cellpadding="10" cellspacing="0" style="background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;margin:12px 0">
  <tr><td style="font-size:13px;color:#9a3412"><b>Deadline:</b> we'd love to launch by the end of next week.</td></tr>
</table>
<p>Full notes are in the attached PDF.</p>
<p>Warm regards,<br>Morgan</p>
${signature('Morgan Lee', 'Creative Director', 'Northstar Studio', '#c2410c')}
</div>`,
        {
          cc: [NADIA],
          attachments: [
            {
              id: 'att-1',
              filename: 'Homepage-review-notes.pdf',
              mimeType: 'application/pdf',
              sizeBytes: 248_000,
              inline: false,
              contentId: null,
            },
          ],
        },
      ),

      // ── BluePeak · SEO: a table of numbers ──
      msg(
        'thread-3',
        26,
        casey,
        [PROJECTS],
        'SEO audit question',
        `<div style="font-family:Helvetica,Arial,sans-serif;font-size:14px;color:#111827">
<p>Hi all,</p>
<p>Thanks for the technical report. Before our call, could you explain why these pages dropped?</p>
<table cellpadding="8" cellspacing="0" style="border-collapse:collapse;font-size:13px">
  <tr style="background:#1e3a8a;color:#fff"><th align="left">Page</th><th align="right">Clicks before</th><th align="right">Clicks now</th></tr>
  <tr><td style="border-bottom:1px solid #e5e7eb">/pricing</td><td align="right" style="border-bottom:1px solid #e5e7eb">1,240</td><td align="right" style="border-bottom:1px solid #e5e7eb;color:#b91c1c">812</td></tr>
  <tr><td style="border-bottom:1px solid #e5e7eb">/integrations</td><td align="right" style="border-bottom:1px solid #e5e7eb">930</td><td align="right" style="border-bottom:1px solid #e5e7eb;color:#b91c1c">605</td></tr>
  <tr><td>/blog/freight-tracking</td><td align="right">2,015</td><td align="right" style="color:#15803d">2,210</td></tr>
</table>
<p>The crawl export is attached.</p>
<p>Casey</p>
</div>`,
        {
          attachments: [
            {
              id: 'att-2',
              filename: 'crawl-export.csv',
              mimeType: 'text/csv',
              sizeBytes: 41_500,
              inline: false,
              contentId: null,
            },
          ],
        },
      ),

      // ── Not linked yet: a new enquiry (plain text, no HTML) ──
      msg('thread-4', 22, jordan, [PROJECTS], 'New project inquiry', '', {
        text: `Hello,

Can you provide a quote for a new website and local SEO for our bakery? We have two locations and want online ordering.

Thanks,
Jordan Reyes
Fresh Bakes`,
      }),

      // ── Not linked yet, in Nadia's own mailbox: only she and Admins can see it ──
      msg(
        'thread-5',
        50,
        priya,
        [NADIA],
        'Partnership proposal',
        `<p>Hi Nadia,</p>
<p>Following our chat at the conference, I've put together a short proposal for a
<i>referral partnership</i> between Brightlane and Dabaran. Could we find 30 minutes next week?</p>
<p>Best,<br>Priya</p>`,
      ),

      // ── Summit Co. · Email: a back-and-forth ──
      msg(
        'thread-6',
        80,
        dana,
        [PROJECTS],
        'November newsletter approval',
        `<p>Hi,</p><p>Please send the November newsletter draft for approval when ready.</p><p>Dana</p>`,
      ),
      msg(
        'thread-6',
        60,
        PROJECTS,
        [dana],
        'Re: November newsletter approval',
        `<p>Hi Dana,</p><p>Here's the draft: <a href="https://preview.dabaran.example/summit-nov">preview link</a>.
Let us know if you'd like any changes.</p><p>Luis Hall<br>Dabaran</p>`,
        { sentById: 'pm-2' },
      ),
      msg(
        'thread-6',
        28,
        dana,
        [PROJECTS],
        'Re: November newsletter approval',
        `<p>Looks great, <b>approved</b>. Please schedule it for Tuesday 9am.</p><p>Dana</p>`,
      ),

      // ── Internal (kinetic-flow): production planning ──
      msg(
        'thread-7',
        3,
        bilal,
        [OPS],
        'Production schedule for this week',
        `<p>Team,</p><p>Here's the plan for this week:</p>
<table cellpadding="6" cellspacing="0" style="border:1px solid #d1d5db;border-collapse:collapse;font-size:13px">
  <tr style="background:#f3f4f6"><th align="left">Day</th><th align="left">Work</th></tr>
  <tr><td>Mon</td><td>Northstar homepage fixes</td></tr>
  <tr><td>Wed</td><td>Summit newsletter build</td></tr>
  <tr><td>Fri</td><td>BluePeak landing pages</td></tr>
</table>
<p>Bilal</p>`,
      ),

      // ── Spam, Trash, and something sent that hasn't had a reply yet ──
      msg(
        'thread-8',
        6,
        addr('Prize Desk', 'winner@prize-claims.example'),
        [PROJECTS],
        'You have won a $1,000 gift card',
        `<p>Click to claim your reward now!</p>`,
      ),
      msg(
        'thread-9',
        70,
        addr('Office Supplies Co', 'deals@officesupplies.example'),
        [PROJECTS],
        'Weekly deals on printer ink',
        `<p>This week only: 20% off ink cartridges.</p>`,
      ),
      msg(
        'thread-10',
        8,
        PROJECTS,
        [addr('Owen Price', 'owen@cedardigital.example')],
        'Maintenance window this Saturday',
        `<p>Hi Owen,</p><p>We'll update the site's plugins this <b>Saturday 10:00–11:00</b>. No action needed.</p><p>Luis Hall<br>Dabaran</p>`,
        { sentById: 'pm-2' },
      ),
    ],
  };
}
