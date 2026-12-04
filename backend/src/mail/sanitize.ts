/**
 * Email HTML clean-up.
 *
 * Received mail keeps its layout (tables, inline styles, <style> blocks, images) but loses
 * anything that could run code or send someone somewhere unsafe: scripts, frames, forms,
 * event handlers, and javascript: links. The browser also shows it in a sandboxed frame
 * with scripts switched off, so this is a second layer of protection.
 *
 * Mail written in the CRM editor keeps only simple formatting.
 */
import sanitizeHtml from 'sanitize-html';

const LAYOUT_ATTRIBUTES = [
  'style',
  'class',
  'align',
  'valign',
  'width',
  'height',
  'bgcolor',
  'background',
  'border',
  'cellpadding',
  'cellspacing',
  'colspan',
  'rowspan',
  'dir',
  'lang',
  'color',
  'face',
  'size',
  'role',
];

/** Links open in a new tab and can't reach back into the CRM. */
const safeLink: sanitizeHtml.Transformer = (tagName, attribs) => ({
  tagName,
  attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer' },
});

const RECEIVED: sanitizeHtml.IOptions = {
  allowedTags: [
    ...sanitizeHtml.defaults.allowedTags,
    'img',
    'style',
    'font',
    'center',
    'span',
    'u',
    's',
    'strike',
    'del',
    'ins',
    'small',
    'big',
    'sup',
    'sub',
    'colgroup',
    'col',
  ],
  // <style> can't run code; email layouts depend on it. It stays inside the sandboxed frame.
  allowVulnerableTags: true,
  allowedAttributes: {
    '*': LAYOUT_ATTRIBUTES,
    a: ['href', 'name', 'title', 'target', 'rel'],
    img: ['src', 'alt', 'title', 'width', 'height'],
    td: ['nowrap'],
    th: ['nowrap', 'scope'],
    ol: ['start', 'type'],
    col: ['span'],
    colgroup: ['span'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['https', 'data', 'cid'] },
  allowProtocolRelative: false,
  // Keep inline styles exactly as sent (they can't run code in today's browsers).
  parseStyleAttributes: false,
  transformTags: { a: safeLink },
};

const COMPOSED: sanitizeHtml.IOptions = {
  allowedTags: [
    'p',
    'div',
    'br',
    'b',
    'strong',
    'i',
    'em',
    'u',
    'ul',
    'ol',
    'li',
    'a',
    'blockquote',
  ],
  allowedAttributes: { a: ['href', 'target', 'rel'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowProtocolRelative: false,
  transformTags: { a: safeLink },
};

/** Received email, ready for the sandboxed frame. */
export const sanitizeReceivedHtml = (html: string) => (html ? sanitizeHtml(html, RECEIVED) : '');

/** A body written in the CRM editor: simple formatting and links only. */
export const sanitizeComposedHtml = (html: string) => sanitizeHtml(html, COMPOSED).trim();
