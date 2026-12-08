import { useEffect, useRef, useState } from 'react';
import type { EmailAttachment } from '@dabaran/shared';
import styles from '@/styles/CRM.module.css';

/**
 * Frame around each email: the HTML can't run scripts, submit forms or load anything but
 * images and fonts, and its styles can't leak into the CRM. Links open in a new tab.
 * (The API has already removed scripts and unsafe links; this is the second layer.)
 */
const SECURITY =
  "default-src 'none'; img-src https: data: blob:; style-src 'unsafe-inline' https:; font-src https: data:";

const frameDocument = (html: string) => `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${SECURITY}">
<base target="_blank">
<style>
  html, body { margin: 0; padding: 0; }
  body { font: 14px/1.6 Manrope, Arial, sans-serif; color: #1c2840; overflow-wrap: anywhere; }
  img { max-width: 100%; height: auto; }
  table { max-width: 100%; }
  p { margin: 0 0 12px; }
  a { color: #5444d3; }
  blockquote { margin: 0 0 0 4px; padding-left: 12px; border-left: 2px solid #dfe5ee; color: #65738b; }
</style></head><body>${html}</body></html>`;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * One email's content, with its original formatting. Plain-text mail is shown as text.
 * Images the email refers to as cid:… (logos, signatures) are fetched and shown in place.
 */
export function MessageBody({
  html: original,
  text,
  inline = [],
  loadImage,
}: {
  html: string;
  text: string;
  inline?: EmailAttachment[];
  loadImage?: (attachmentId: string) => Promise<Blob | null>;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(80);
  const [html, setHtml] = useState(original);

  useEffect(() => {
    setHtml(original);
    const wanted = inline.filter(a => a.contentId && original.includes(`cid:${a.contentId}`));
    if (!loadImage || !wanted.length) return;
    let live = true;
    const urls: string[] = [];
    void Promise.all(wanted.map(async a => [a.contentId!, await loadImage(a.id)] as const)).then(
      found => {
        if (!live) return;
        let next = original;
        for (const [cid, blob] of found) {
          if (!blob) continue;
          const url = URL.createObjectURL(blob);
          urls.push(url);
          next = next.replace(new RegExp(`cid:${escapeRegExp(cid)}`, 'g'), url);
        }
        setHtml(next);
      },
    );
    return () => {
      live = false;
      urls.forEach(u => URL.revokeObjectURL(u));
    };
    // Re-run only when the message itself changes.
  }, [original]);

  useEffect(() => {
    const iframe = frame.current;
    if (!html || !iframe) return;
    let observer: ResizeObserver | undefined;
    // The frame shares our origin (scripts stay off), so we can measure it to fit its content.
    const fit = () => {
      const doc = iframe.contentDocument;
      if (!doc?.body) return;
      setHeight(Math.ceil(doc.documentElement.scrollHeight));
      observer?.disconnect();
      observer = new ResizeObserver(() => setHeight(Math.ceil(doc.documentElement.scrollHeight)));
      observer.observe(doc.body);
    };
    iframe.addEventListener('load', fit);
    fit();
    return () => {
      iframe.removeEventListener('load', fit);
      observer?.disconnect();
    };
  }, [html]);

  if (!html) return <div className={styles.mailText}>{text}</div>;
  return (
    <iframe
      ref={frame}
      className={styles.mailFrame}
      title="Email message"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={frameDocument(html)}
      style={{ height }}
    />
  );
}
