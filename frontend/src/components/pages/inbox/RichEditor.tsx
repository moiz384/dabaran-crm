import { useEffect, useRef, type ReactNode } from 'react';
import { Bold, Italic, Link2, List, Paperclip, Underline } from 'lucide-react';
import styles from '@/styles/CRM.module.css';

/**
 * Small formatted-text editor for replies and new email: bold, italic, underline, bullet
 * lists and links. Pasted content arrives as plain text, so nothing unexpected is sent.
 * The API keeps only these formats.
 *
 * Change `resetKey` to clear it (e.g. after sending).
 */
export function RichEditor({
  label,
  placeholder,
  disabled = false,
  resetKey,
  onChange,
  onAttach,
}: {
  label: string;
  placeholder: string;
  disabled?: boolean;
  resetKey: number;
  onChange: (html: string) => void;
  /** Opens the file picker; without it the Attach button is off. */
  onAttach?: () => void;
}) {
  const area = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (area.current) area.current.innerHTML = '';
    onChange('');
    // Only when asked to clear.
  }, [resetKey]);

  const sync = () => {
    const el = area.current;
    if (!el) return;
    // Browsers leave a stray <br> behind when everything is deleted; keep the placeholder working.
    if (!el.textContent?.trim() && !el.querySelector('li')) el.innerHTML = '';
    onChange(el.innerHTML);
  };

  const format = (command: string, value?: string) => {
    area.current?.focus();
    document.execCommand(command, false, value);
    sync();
  };

  const addLink = () => {
    // The "Link address" box takes focus away and the browser forgets the selection, so
    // remember the selected text first and put the selection back before linking it.
    const selection = window.getSelection();
    const range =
      selection?.rangeCount &&
      area.current?.contains(selection.getRangeAt(0).commonAncestorContainer)
        ? selection.getRangeAt(0).cloneRange()
        : null;
    const entered = window.prompt('Link address', 'https://')?.trim();
    if (!entered || entered === 'https://') return;
    const url = /^(https?:|mailto:)/i.test(entered) ? entered : `https://${entered}`;
    area.current?.focus();
    if (range) {
      const restored = window.getSelection();
      restored?.removeAllRanges();
      restored?.addRange(range);
    }
    if (range && !range.collapsed) {
      format('createLink', url);
    } else {
      // Nothing selected: insert the address itself as the link text.
      const safe = url.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      format('insertHTML', `<a href="${safe}">${safe}</a>&nbsp;`);
    }
  };

  const tool = (title: string, icon: ReactNode, run: () => void, off = false) => (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled || off}
      // Keep the text selection while clicking the toolbar.
      onMouseDown={e => e.preventDefault()}
      onClick={run}
    >
      {icon}
    </button>
  );

  return (
    <div className={`${styles.richEditor} ${disabled ? styles.richEditorDisabled : ''}`}>
      <div
        ref={area}
        className={styles.editorArea}
        contentEditable={!disabled}
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        aria-disabled={disabled}
        data-placeholder={placeholder}
        onInput={sync}
        onPaste={e => {
          e.preventDefault();
          document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
          sync();
        }}
      />
      <div className={styles.editorTools}>
        {tool('Bold', <Bold size={15} />, () => format('bold'))}
        {tool('Italic', <Italic size={15} />, () => format('italic'))}
        {tool('Underline', <Underline size={15} />, () => format('underline'))}
        {tool('Bulleted list', <List size={15} />, () => format('insertUnorderedList'))}
        {tool('Link', <Link2 size={15} />, addLink)}
        {tool(
          'Attach files (up to 3 MB in total)',
          <Paperclip size={15} />,
          () => onAttach?.(),
          !onAttach,
        )}
      </div>
    </div>
  );
}
