import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { MENTION_RE, mentionToken, type Member } from '@dabaran/shared';
import { Avatar } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/** At most this many people in the @ list. */
const MAX_OPTIONS = 6;

/** The "@que" being typed just before the caret, if any (names can have spaces). */
function typedMention(text: string, caret: number) {
  const before = text.slice(0, caret);
  const m = before.match(/(^|[\s(])@([^@\n]{0,30})$/);
  if (!m) return null;
  return { start: caret - m[2].length - 1, query: m[2] };
}

/**
 * A comment box where typing @ lists staff to mention. The box shows "@Ayra Khan"; `toMessage`
 * turns the picked names into `@[Ayra Khan](id)` for saving, so the right person is notified.
 */
export function useMentions(members: Member[]) {
  const picked = useRef(new Map<string, Member>());
  return {
    remember: (m: Member) => picked.current.set(m.id, m),
    /** The text to save: each picked "@Name" still in it becomes a mention. */
    toMessage(text: string) {
      let out = text;
      const people = [...picked.current.values()].sort((a, b) => b.name.length - a.name.length);
      for (const m of people) {
        if (!members.some(x => x.id === m.id)) continue;
        out = out.split(`@${m.name}`).join(mentionToken(m));
      }
      return out;
    },
    reset: () => picked.current.clear(),
  };
}

export function MentionTextarea({
  value,
  onChange,
  members,
  onPick,
  placeholder,
  rows = 3,
  label,
}: {
  value: string;
  onChange: (text: string) => void;
  /** People who can be mentioned (active staff). */
  members: Member[];
  onPick: (m: Member) => void;
  placeholder?: string;
  rows?: number;
  label: string;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState(false);
  /** Where the cursor goes after a name is put in (set as soon as the box shows it). */
  const caretAfterPick = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = caretAfterPick.current;
    if (at === null || !box.current) return;
    caretAfterPick.current = null;
    box.current.focus();
    box.current.setSelectionRange(at, at);
  }, [value]);

  const typing = typedMention(value, caret);
  const options = useMemo(() => {
    if (!typing) return [];
    const q = typing.query.trim().toLowerCase();
    return members
      .filter(
        m =>
          !q ||
          m.name
            .toLowerCase()
            .split(/\s+/)
            .some(w => w.startsWith(q)) ||
          m.name.toLowerCase().startsWith(q),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, MAX_OPTIONS);
  }, [typing?.query, members]);
  const open = Boolean(typing) && options.length > 0 && !closed;

  const pick = (m: Member) => {
    if (!typing) return;
    const insert = `@${m.name} `;
    const next = value.slice(0, typing.start) + insert + value.slice(caret);
    const at = typing.start + insert.length;
    caretAfterPick.current = at;
    onPick(m);
    onChange(next);
    setCaret(at);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive(i => (i + step + options.length) % options.length);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      pick(options[Math.min(active, options.length - 1)]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setClosed(true);
    }
  };

  return (
    <div className={styles.mentionField}>
      <textarea
        ref={box}
        aria-label={label}
        value={value}
        rows={rows}
        placeholder={placeholder}
        onChange={e => {
          onChange(e.target.value);
          setCaret(e.target.selectionStart);
          setActive(0);
          setClosed(false);
        }}
        onSelect={e => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={onKeyDown}
        onBlur={() => setTimeout(() => setClosed(true), 150)}
        onFocus={() => setClosed(false)}
      />
      {open && (
        <ul className={styles.mentionMenu} role="listbox" aria-label="Mention someone">
          {options.map((m, i) => (
            <li
              key={m.id}
              role="option"
              aria-selected={i === active}
              className={i === active ? styles.mentionActive : ''}
              onMouseDown={e => {
                e.preventDefault();
                pick(m);
              }}
              onMouseEnter={() => setActive(i)}
            >
              <Avatar name={m.name} src={m.avatarUrl} size="sm" />
              <span>
                <strong>{m.name}</strong>
                <small>{m.jobTitle || m.email || ''}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A saved comment with its @mentions highlighted (yours stand out). */
export function CommentText({ text, viewerId }: { text: string; viewerId: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION_RE)) {
    const at = m.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    parts.push(
      <span key={at} className={`${styles.mention} ${m[2] === viewerId ? styles.mentionMe : ''}`}>
        @{m[1]}
      </span>,
    );
    last = at + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <p className={styles.preWrap}>{parts}</p>;
}
