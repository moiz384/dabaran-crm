/**
 * Builds the raw email (RFC 5322 / MIME) that Gmail sends for the CRM: a plain-text and an
 * HTML version, attachments, and the reply headers that keep a conversation together in every
 * email app (In-Reply-To, References).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { EmailAddress } from '@dabaran/shared';

export interface MimeAttachment {
  filename: string;
  mimeType: string;
  content: Buffer;
}

export interface MimeEmail {
  from: EmailAddress;
  to: EmailAddress[];
  cc: EmailAddress[];
  /** Gmail delivers to these and removes the header from everyone else's copy. */
  bcc?: EmailAddress[];
  subject: string;
  html: string;
  text: string;
  /** Message-ID of the email being answered. */
  inReplyTo?: string | null;
  /** The answered email's References plus its Message-ID. */
  references?: string[];
  attachments?: MimeAttachment[];
  /** Extra headers, e.g. the CRM's own alert marker. Names and values must be plain ASCII. */
  extraHeaders?: Record<string, string>;
}

// eslint-disable-next-line no-control-regex
const isAscii = (s: string) => /^[\x00-\x7F]*$/.test(s);

/** Header text: as-is when ASCII, otherwise an RFC 2047 encoded-word. */
export const encodeHeader = (s: string) =>
  isAscii(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`;

/** `"Taylor Chen" <taylor@x.com>`, with the name encoded when needed. */
export function formatAddress(a: EmailAddress): string {
  const name = a.name.trim();
  if (!name) return a.email;
  const display = isAscii(name) ? `"${name.replace(/(["\\])/g, '\\$1')}"` : encodeHeader(name);
  return `${display} <${a.email}>`;
}

/** Base64 wrapped at 76 characters, as MIME requires. */
const base64Lines = (data: Buffer) =>
  data.toString('base64').replace(/.{76}/g, '$&\r\n').replace(/\r\n$/, '');

/** `filename="report.pdf"`, or RFC 2231 `filename*=UTF-8''…` for non-ASCII names. */
const fileParam = (key: string, filename: string) => {
  const safe = filename.replace(/[\r\n"\\]/g, '_');
  return isAscii(safe) ? `${key}="${safe}"` : `${key}*=UTF-8''${encodeURIComponent(safe)}`;
};

const boundary = () => `=_dabaran_${randomBytes(12).toString('hex')}`;

/** A fresh Message-ID on the sender's domain. */
export const newMessageId = (fromAddress: string) =>
  `<${randomUUID()}@${fromAddress.split('@')[1] || 'dabaran.com'}>`;

/** The whole email as text, ready to base64url-encode for Gmail's `raw` field. */
export function buildMime(email: MimeEmail, messageId = newMessageId(email.from.email)): string {
  const headers = [
    `From: ${formatAddress(email.from)}`,
    `To: ${email.to.map(formatAddress).join(', ')}`,
    ...(email.cc.length ? [`Cc: ${email.cc.map(formatAddress).join(', ')}`] : []),
    ...(email.bcc?.length ? [`Bcc: ${email.bcc.map(formatAddress).join(', ')}`] : []),
    `Subject: ${encodeHeader(email.subject)}`,
    `Message-ID: ${messageId}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    ...(email.inReplyTo ? [`In-Reply-To: ${email.inReplyTo}`] : []),
    ...(email.references?.length ? [`References: ${email.references.join(' ')}`] : []),
    ...Object.entries(email.extraHeaders ?? {}).map(
      ([name, value]) => `${name}: ${value.replace(/[\r\n]/g, ' ')}`,
    ),
    'MIME-Version: 1.0',
  ];

  const alt = boundary();
  const alternative = [
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    '',
    `--${alt}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(Buffer.from(email.text, 'utf8')),
    `--${alt}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(Buffer.from(email.html, 'utf8')),
    `--${alt}--`,
  ].join('\r\n');

  const files = email.attachments ?? [];
  if (!files.length) return [...headers, alternative].join('\r\n') + '\r\n';

  const mixed = boundary();
  const parts = [
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
    '',
    `--${mixed}`,
    alternative,
    ...files.flatMap(f => [
      `--${mixed}`,
      `Content-Type: ${f.mimeType || 'application/octet-stream'}; ${fileParam('name', f.filename)}`,
      `Content-Disposition: attachment; ${fileParam('filename', f.filename)}`,
      'Content-Transfer-Encoding: base64',
      '',
      base64Lines(f.content),
    ]),
    `--${mixed}--`,
  ];
  return [...headers, ...parts].join('\r\n') + '\r\n';
}

/** Gmail's `raw` field: the email in base64url. */
export const toGmailRaw = (mime: string) =>
  Buffer.from(mime, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
