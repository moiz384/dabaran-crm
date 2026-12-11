import { useEffect, useRef, useState } from 'react';
import { Check, Plus, Tag, Trash2, UserCheck, X } from 'lucide-react';
import {
  canManageStaff,
  TAG_COLORS,
  TAG_NAME_MAX,
  validateTagInput,
  type CRMState,
  type EmailTag,
  type Member,
  type TagColor,
  type ThreadSummary,
} from '@dabaran/shared';
import { findMember } from '@/lib/selectors';
import { listTime } from './inboxFormat';
import styles from '@/styles/CRM.module.css';

const TAG_CLASS: Record<TagColor, string> = {
  red: styles.tagRed,
  orange: styles.tagOrange,
  amber: styles.tagAmber,
  green: styles.tagGreen,
  teal: styles.tagTeal,
  blue: styles.tagBlue,
  violet: styles.tagViolet,
  pink: styles.tagPink,
  gray: styles.tagGray,
};

/** A colored tag label; with onRemove it gets a small × button. */
export function TagChip({ tag, onRemove }: { tag: EmailTag; onRemove?: () => void }) {
  return (
    <span className={`${styles.tagChip} ${TAG_CLASS[tag.color]}`}>
      {tag.name}
      {onRemove && (
        <button type="button" aria-label={`Remove tag ${tag.name}`} onClick={onRemove}>
          <X size={11} />
        </button>
      )}
    </span>
  );
}

/** Just the color, e.g. beside a tag folder. */
export function TagDot({ color }: { color: TagColor }) {
  return <i className={`${styles.tagDot} ${TAG_CLASS[color]}`} aria-hidden />;
}

/**
 * Who a conversation is assigned to, and its tags (shared by everyone). Shown under the subject
 * of an open conversation in the Inbox and on project pages.
 */
export function TriageBar({
  state,
  actor,
  thread,
  tags,
  onAssign,
  onTag,
  onCreateTag,
  onDeleteTag,
}: {
  state: CRMState;
  actor: Member;
  thread: ThreadSummary;
  tags: EmailTag[];
  onAssign: (memberId: string | null) => Promise<void>;
  onTag: (tagId: string, on: boolean) => Promise<void>;
  onCreateTag: (name: string, color: TagColor) => Promise<EmailTag | null>;
  onDeleteTag: (tag: EmailTag) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const run = (work: Promise<unknown>) => {
    setBusy(true);
    void work.finally(() => setBusy(false));
  };

  const people = [...state.members].sort((a, b) => a.name.localeCompare(b.name));
  const assignedBy = findMember(state, thread.assignedBy);
  const onThread = thread.tagIds
    .map(id => tags.find(t => t.id === id))
    .filter((t): t is EmailTag => Boolean(t));

  return (
    <div className={styles.triageBar}>
      <label className={styles.assignField}>
        <UserCheck size={14} aria-hidden />
        <span>Assigned to</span>
        <select
          value={thread.assignedTo ?? ''}
          disabled={busy}
          onChange={e => run(onAssign(e.target.value || null))}
        >
          <option value="">Nobody</option>
          {people.map(m => (
            <option key={m.id} value={m.id}>
              {m.id === actor.id ? `Me (${m.name})` : m.name}
              {m.department ? ` · ${m.department}` : ''}
            </option>
          ))}
        </select>
        {thread.assignedTo && assignedBy && thread.assignedAt && (
          <small>
            by {assignedBy.id === actor.id ? 'you' : assignedBy.name} ·{' '}
            {listTime(thread.assignedAt)}
          </small>
        )}
      </label>

      <div className={styles.tagRow}>
        {onThread.map(t => (
          <TagChip key={t.id} tag={t} onRemove={busy ? undefined : () => run(onTag(t.id, false))} />
        ))}
        <div className={styles.tagPickerWrap}>
          <button
            type="button"
            className={styles.textLink}
            aria-expanded={picking}
            onClick={() => setPicking(p => !p)}
          >
            {onThread.length ? <Plus size={13} /> : <Tag size={13} />}{' '}
            {onThread.length ? 'Tag' : 'Add a tag'}
          </button>
          {picking && (
            <TagPicker
              actor={actor}
              tags={tags}
              selected={thread.tagIds}
              busy={busy}
              onClose={() => setPicking(false)}
              onToggle={(id, on) => run(onTag(id, on))}
              onCreate={(name, color) => run(onCreateTag(name, color))}
              onDelete={tag => run(onDeleteTag(tag))}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function TagPicker({
  actor,
  tags,
  selected,
  busy,
  onClose,
  onToggle,
  onCreate,
  onDelete,
}: {
  actor: Member;
  tags: EmailTag[];
  selected: string[];
  busy: boolean;
  onClose: () => void;
  onToggle: (tagId: string, on: boolean) => void;
  onCreate: (name: string, color: TagColor) => void;
  onDelete: (tag: EmailTag) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState<TagColor>('violet');
  const [problem, setProblem] = useState('');
  const isAdmin = canManageStaff(actor.role);

  // Close on Escape or a click outside.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onClick = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [onClose]);

  const create = () => {
    try {
      const clean = validateTagInput(name, color);
      setProblem('');
      onCreate(clean.name, clean.color);
      setName('');
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Check the tag name');
    }
  };

  return (
    <div ref={box} className={styles.tagPicker} role="dialog" aria-label="Tags">
      <ul>
        {tags.map(t => {
          const on = selected.includes(t.id);
          return (
            <li key={t.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                disabled={busy}
                className={styles.tagOption}
                onClick={() => onToggle(t.id, !on)}
              >
                <span className={styles.tagCheck}>{on && <Check size={12} />}</span>
                <TagChip tag={t} />
              </button>
              {(isAdmin || t.createdBy === actor.id) && (
                <button
                  type="button"
                  className={styles.tagDelete}
                  aria-label={`Delete tag ${t.name} everywhere`}
                  title="Delete this tag everywhere"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(`Delete the tag "${t.name}" from every conversation?`)) {
                      onDelete(t);
                    }
                  }}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </li>
          );
        })}
        {!tags.length && <li className={styles.tableNote}>No tags yet.</li>}
      </ul>
      <form
        className={styles.newTag}
        onSubmit={e => {
          e.preventDefault();
          create();
        }}
      >
        <input
          value={name}
          maxLength={TAG_NAME_MAX}
          onChange={e => setName(e.target.value)}
          placeholder="New tag, e.g. Design"
          aria-label="New tag name"
        />
        <div className={styles.swatches} role="radiogroup" aria-label="Tag color">
          {TAG_COLORS.map(c => (
            <button
              type="button"
              key={c}
              role="radio"
              aria-checked={color === c}
              aria-label={c}
              title={c}
              className={`${styles.swatch} ${TAG_CLASS[c]} ${color === c ? styles.swatchOn : ''}`}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
        {problem && (
          <p className={styles.formError} role="alert">
            {problem}
          </p>
        )}
        <button type="submit" className={styles.textLink} disabled={busy || !name.trim()}>
          <Plus size={13} /> Create and add
        </button>
      </form>
    </div>
  );
}
