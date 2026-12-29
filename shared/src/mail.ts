/**
 * Email in the CRM (Figma W24–W26 "Shared inbox"): types and rules used by both the Inbox
 * screen and the API.
 *
 * Mail is copied in from the company's Google Workspace mailboxes by the Gmail sync. One
 * conversation is one thread, even when the same emails sit in several mailboxes.
 *
 * Who can read a conversation (same rule as can_read_thread in 0012_email_triage.sql):
 *   linked to a project or client → every active staff member (everyone sees every project)
 *   not linked yet                → the owners of its mailboxes, people given access to a
 *                                   shared mailbox, and the person it's assigned to.
 *                                   Admins don't read other people's mail.
 *
 * Triage: a conversation can be assigned to one staff member and carry any number of the
 * company-wide colored tags (Urgent, Needs reply…). Both are shared: everyone sees the same.
 */
import { emailDomain, isCompanyEmail } from './domain';

export interface EmailAddress {
  name: string;
  email: string;
}

export type MailboxStatus = 'connected' | 'disconnected' | 'error';

/** A connected Google mailbox, with what the signed-in member may do with it. */
export interface Mailbox {
  id: string;
  address: string;
  displayName: string;
  /** personal = one person's Gmail; shared = a team address such as projects@. */
  kind: 'personal' | 'shared';
  status: MailboxStatus;
  canRead: boolean;
  canSend: boolean;
  /** False on internal-only domains: they can't email clients. Both company domains can today. */
  canEmailClients: boolean;
  lastSyncedAt: string | null;
}

/** One row in the conversation list. */
export interface ThreadSummary {
  id: string;
  subject: string;
  /** Start of the latest message, as plain text. */
  snippet: string;
  /** Who sent the latest message. */
  from: EmailAddress;
  participants: EmailAddress[];
  lastMessageAt: string;
  messageCount: number;
  unread: boolean;
  hasAttachments: boolean;
  projectId: string | null;
  clientId: string | null;
  /** auto = matched by the sync; manual = someone chose the project. */
  linkSource: 'auto' | 'manual' | null;
  /** The mailboxes this conversation is in. */
  mailboxIds: string[];
  /**
   * Gmail labels on YOUR copies (INBOX, SENT, SPAM, TRASH, STARRED…), which decide its folders.
   * Empty when it isn't in any of your mailboxes (e.g. a colleague's, linked to a project).
   */
  labels: string[];
  /**
   * In one of your mailboxes (own or shared with you). Archived mail can have no labels at all,
   * so this, not `labels`, says whether it's yours.
   */
  mine: boolean;
  /**
   * You sent, or were on To, Cc or Bcc of, one of its messages (your linked accounts count
   * too). You can read it even when it's only in a colleague's mailbox.
   */
  involved: boolean;
  /** The staff member it's assigned to, who it was assigned by, and when. */
  assignedTo: string | null;
  assignedBy: string | null;
  assignedAt: string | null;
  /** Tags on it, in the order they were added. */
  tagIds: string[];
}

/** Tag colors (the chip styles in the app). */
export type TagColor =
  'red' | 'orange' | 'amber' | 'green' | 'teal' | 'blue' | 'violet' | 'pink' | 'gray';
export const TAG_COLORS: TagColor[] = [
  'red',
  'orange',
  'amber',
  'green',
  'teal',
  'blue',
  'violet',
  'pink',
  'gray',
];
export const TAG_NAME_MAX = 30;

/** A shared, company-wide label for conversations. */
export interface EmailTag {
  id: string;
  name: string;
  color: TagColor;
  /** Who made it (they, or an Admin, may delete it). null for the starting set. */
  createdBy: string | null;
}

/** Throws a message the user can act on when a tag can't be created. */
export function validateTagInput(name: string, color: string): { name: string; color: TagColor } {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('Name the tag');
  if (clean.length > TAG_NAME_MAX) throw new Error(`Keep tag names to ${TAG_NAME_MAX} characters`);
  if (!TAG_COLORS.includes(color as TagColor)) throw new Error('Choose one of the tag colors');
  return { name: clean, color: color as TagColor };
}

/** Things a person can do to a conversation in their own mailbox (applied in Gmail too). */
export type ThreadAction =
  'archive' | 'inbox' | 'trash' | 'untrash' | 'spam' | 'not_spam' | 'star' | 'unstar' | 'unread';
export const THREAD_ACTIONS: ThreadAction[] = [
  'archive',
  'inbox',
  'trash',
  'untrash',
  'spam',
  'not_spam',
  'star',
  'unstar',
  'unread',
];
/** The banner after an action. */
export const THREAD_ACTION_DONE: Record<ThreadAction, string> = {
  archive: 'Conversation archived',
  inbox: 'Conversation moved to the Inbox',
  trash: 'Conversation moved to Trash',
  untrash: 'Conversation restored from Trash',
  spam: 'Conversation reported as spam',
  not_spam: 'Conversation moved back to the Inbox',
  star: 'Conversation starred',
  unstar: 'Star removed',
  unread: 'Marked as unread',
};

/**
 * Gmail label changes for an action (Trash and Restore use Gmail's own trash/untrash, and
 * Mark unread applies to the latest message only).
 */
export const ACTION_LABELS: Record<
  Exclude<ThreadAction, 'trash' | 'untrash' | 'unread'>,
  { add: string[]; remove: string[] }
> = {
  archive: { add: [], remove: ['INBOX'] },
  inbox: { add: ['INBOX'], remove: [] },
  spam: { add: ['SPAM'], remove: ['INBOX'] },
  not_spam: { add: ['INBOX'], remove: ['SPAM'] },
  star: { add: ['STARRED'], remove: [] },
  unstar: { add: [], remove: ['STARRED'] },
};

/** The mail folders, like Gmail's. */
export type MailFolder = 'inbox' | 'starred' | 'sent' | 'spam' | 'trash' | 'all';
export const MAIL_FOLDERS: { id: MailFolder; label: string }[] = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'starred', label: 'Starred' },
  { id: 'sent', label: 'Sent' },
  { id: 'spam', label: 'Spam' },
  { id: 'trash', label: 'Trash' },
  { id: 'all', label: 'All mail' },
];

/** In Spam or Trash: kept out of the Inbox, All mail and the project folders. */
export const isBinned = (t: Pick<ThreadSummary, 'labels'>) =>
  t.labels.includes('TRASH') || t.labels.includes('SPAM');

/** Whether a conversation belongs in a folder (Gmail's rules, on your own copies). */
export function inFolder(t: Pick<ThreadSummary, 'labels' | 'mine'>, folder: MailFolder): boolean {
  const has = (l: string) => t.labels.includes(l);
  switch (folder) {
    case 'inbox':
      return has('INBOX') && !isBinned(t);
    case 'starred':
      return has('STARRED') && !isBinned(t);
    case 'sent':
      return has('SENT') && !has('TRASH');
    case 'spam':
      return has('SPAM');
    case 'trash':
      return has('TRASH');
    case 'all':
      // Everything of yours except Spam and Trash, archived mail included.
      return t.mine && !isBinned(t);
  }
}

export interface EmailAttachment {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  /** Inline images (shown inside the message), as opposed to files to download. */
  inline: boolean;
  /** For inline images: the id the HTML refers to as cid:<contentId>. */
  contentId: string | null;
}

/** A file attached in the CRM editor (base64 content). */
export interface OutgoingAttachment {
  filename: string;
  mimeType: string;
  /** Base64 file content. */
  data: string;
}

/**
 * Attachments sent from the CRM: total size limit. The whole request must stay under the
 * hosting provider's 4.5 MB request limit, and base64 adds a third.
 */
export const OUTGOING_ATTACHMENTS_MAX_BYTES = 3 * 1024 * 1024;
export const OUTGOING_ATTACHMENTS_MAX_FILES = 10;

/** Bytes in a base64 string. */
export const base64Bytes = (data: string) => Math.floor((data.replace(/=+$/, '').length * 3) / 4);

/** Throws a message the user can act on when attachments can't be sent. */
export function validateOutgoingAttachments(files: OutgoingAttachment[]): void {
  if (files.length > OUTGOING_ATTACHMENTS_MAX_FILES) {
    throw new Error(`Attach at most ${OUTGOING_ATTACHMENTS_MAX_FILES} files`);
  }
  const total = files.reduce((n, f) => n + base64Bytes(f.data), 0);
  if (total > OUTGOING_ATTACHMENTS_MAX_BYTES) {
    throw new Error('Attachments can be up to 3 MB in total. Send bigger files as a link.');
  }
  if (files.some(f => !f.filename.trim())) throw new Error('Every attachment needs a file name');
}

export interface EmailMessage {
  id: string;
  threadId: string;
  from: EmailAddress;
  to: EmailAddress[];
  cc: EmailAddress[];
  /** Only known for email sent by the company (the sender's own copy). */
  bcc: EmailAddress[];
  subject: string;
  sentAt: string;
  /**
   * The original HTML with scripts, event handlers and unsafe links removed by the API.
   * Shown in a sandboxed frame so its styles can't affect the CRM. Empty for plain-text mail.
   */
  html: string;
  text: string;
  direction: 'inbound' | 'outbound';
  /** The staff member who sent it from the CRM, if they did. */
  sentById: string | null;
  attachments: EmailAttachment[];
}

export interface ReplyInput {
  /** The mailbox to send from. */
  mailboxId: string;
  /** Formatted body from the CRM editor; the API keeps only simple formatting. */
  html: string;
  /** Also reply to everyone else on the latest message. */
  replyAll?: boolean;
  /** Extra people to copy, on top of the usual reply recipients. */
  cc?: string[];
  /** Blind copies: they receive it, nobody else sees them. */
  bcc?: string[];
  attachments?: OutgoingAttachment[];
}

export interface ComposeInput {
  mailboxId: string;
  to: string[];
  cc?: string[];
  /** Blind copies: they receive it, nobody else sees them. */
  bcc?: string[];
  subject: string;
  html: string;
  /** Link the new conversation to this project straight away. */
  projectId?: string | null;
  attachments?: OutgoingAttachment[];
}

/** Largest message body the CRM editor may send. */
export const EMAIL_BODY_MAX_CHARS = 50_000; // fits inside the API's 100 kB request limit

const EMAIL_PATTERN = /^[^\s@<>(),;:"[\]]+@[^\s@<>(),;:"[\]]+\.[a-z]{2,}$/i;

export const isValidEmail = (email: string) => EMAIL_PATTERN.test(email.trim());

/** "a@x.com, b@y.com; c@z.com" → ['a@x.com', 'b@y.com', 'c@z.com'] */
export const parseAddressList = (text: string) =>
  text
    .split(/[,;\s]+/)
    .map(s => s.trim())
    .filter(Boolean);

/** "Re: Subject", without stacking prefixes. */
export const replySubject = (subject: string) =>
  /^\s*re\s*:/i.test(subject) ? subject.trim() : `Re: ${subject.trim() || '(no subject)'}`;

/** "Taylor Chen" or, when the name is missing, the address. */
export const addressLabel = (a: EmailAddress) => a.name.trim() || a.email;

/** Plain text from simple HTML: for snippets and for checking that a body isn't empty. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/** Same rule as can_read_thread in 0020_emails_youre_on.sql. */
export function canReadThread(
  thread: Pick<ThreadSummary, 'projectId' | 'clientId' | 'mailboxIds' | 'assignedTo'> & {
    involved?: boolean;
  },
  readableMailboxIds: ReadonlySet<string>,
  viewerId: string,
): boolean {
  if (thread.projectId || thread.clientId) return true;
  if (thread.assignedTo && thread.assignedTo === viewerId) return true;
  if (thread.involved) return true;
  return thread.mailboxIds.some(id => readableMailboxIds.has(id));
}

/** Whether any of `addresses` sent, or is on To, Cc or Bcc of, any of these messages. */
export function isOnMessages(
  messages: Pick<EmailMessage, 'from' | 'to' | 'cc' | 'bcc'>[],
  addresses: Iterable<string>,
): boolean {
  const mine = new Set([...addresses].map(a => a.trim().toLowerCase()).filter(Boolean));
  return messages.some(m =>
    [m.from, ...m.to, ...m.cc, ...m.bcc].some(a => mine.has(a.email.trim().toLowerCase())),
  );
}

const sameAddress = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Who a reply goes to. Replies answer the latest message that didn't come from the sending
 * mailbox; Reply all adds everyone else on it. The sending mailbox is never a recipient.
 */
export function replyRecipients(
  messages: Pick<EmailMessage, 'from' | 'to' | 'cc'>[],
  fromAddress: string,
  replyAll: boolean,
): { to: EmailAddress[]; cc: EmailAddress[] } {
  const latest = messages[messages.length - 1];
  if (!latest) return { to: [], cc: [] };
  const answering =
    [...messages].reverse().find(m => !sameAddress(m.from.email, fromAddress)) ?? null;

  const seen = new Set([fromAddress.trim().toLowerCase()]);
  const keep = (list: EmailAddress[]) =>
    list.filter(a => {
      const key = a.email.trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  // Every message came from this mailbox: follow up with the same people.
  const to = keep(answering ? [answering.from] : latest.to);
  const source = answering ?? latest;
  const cc = replyAll ? keep([...source.to, ...source.cc]) : [];
  return { to, cc };
}

/**
 * Adds typed-in addresses to a recipient list, skipping duplicates and anyone in `exclude`
 * (e.g. the To list, so nobody gets the same email twice).
 */
export function addAddresses(
  list: EmailAddress[],
  extra: string[] = [],
  exclude: EmailAddress[] = [],
): EmailAddress[] {
  const seen = new Set([...list, ...exclude].map(a => a.email.trim().toLowerCase()));
  const added = extra
    .map(e => e.trim())
    .filter(e => e && !seen.has(e.toLowerCase()) && (seen.add(e.toLowerCase()), true))
    .map(email => ({ name: '', email }));
  return [...list, ...added];
}

/** Throws a message the user can act on when an email can't be sent. */
export function validateOutgoingEmail(input: {
  mailbox: Pick<Mailbox, 'address' | 'canSend' | 'canEmailClients' | 'status'>;
  to: string[];
  cc: string[];
  bcc?: string[];
  html: string;
  subject: string;
  /** Extra domains that count as the company's own (the connected mailboxes' domains). */
  internalDomains?: string[];
}): void {
  const { mailbox } = input;
  if (!mailbox.canSend)
    throw new Error(`You don't have permission to send from ${mailbox.address}`);
  if (mailbox.status !== 'connected') throw new Error(`${mailbox.address} is not connected`);
  const recipients = [...input.to, ...input.cc, ...(input.bcc ?? [])];
  if (!input.to.length) throw new Error('Add at least one recipient');
  const invalid = recipients.find(r => !isValidEmail(r));
  if (invalid) throw new Error(`"${invalid}" is not a valid email address`);
  if (!input.subject.trim()) throw new Error('Add a subject');
  if (input.html.length > EMAIL_BODY_MAX_CHARS) throw new Error('The message is too long');
  if (!htmlToText(input.html)) throw new Error('Write a message');

  // Internal-only mailboxes may only write to company addresses (no such domain today).
  const internal = new Set([emailDomain(mailbox.address), ...(input.internalDomains ?? [])]);
  const external = recipients.find(r => !isCompanyEmail(r) && !internal.has(emailDomain(r)));
  if (!mailbox.canEmailClients && external) {
    throw new Error(
      `${mailbox.address} is for internal email only. Send to ${external} from a client-facing mailbox.`,
    );
  }
}
