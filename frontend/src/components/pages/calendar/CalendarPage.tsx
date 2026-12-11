import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Flag, Play, SquareCheck } from 'lucide-react';
import { dueState, type CRMState, type Member } from '@dabaran/shared';
import { findClient } from '@/lib/selectors';
import { isMyTask, localDay } from '@/lib/work';
import { Card, PageHeading } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

type Kind = 'task' | 'deadline' | 'start';

interface CalendarItem {
  id: string;
  kind: Kind;
  day: string;
  title: string;
  /** Client name, for context. */
  detail: string;
  late: boolean;
  done: boolean;
  open: () => void;
}

const KIND_LABEL: Record<Kind, string> = {
  task: 'Task due',
  deadline: 'Project due',
  start: 'Project starts',
};
const KIND_ICON = { task: SquareCheck, deadline: Flag, start: Play };
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Items shown in a day cell before "+N more". */
const PER_DAY = 3;

/** The 6×7 grid of days for a month, starting on Monday. */
function monthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - ((first.getDay() + 6) % 7));
  return Array.from(
    { length: 42 },
    (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i),
  );
}

/**
 * Calendar of the CRM's dates: task due dates, project deadlines and planned project starts.
 * No Figma screen exists for it; it follows the app's own style.
 */
export function CalendarPage({
  state,
  actor,
  onTask,
  onProject,
}: {
  state: CRMState;
  actor: Member;
  onTask: (id: string) => void;
  onProject: (id: string) => void;
}) {
  const today = new Date();
  const [cursor, setCursor] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [who, setWho] = useState<'all' | 'mine'>('mine');
  const [shown, setShown] = useState<Record<Kind, boolean>>({
    task: true,
    deadline: true,
    start: true,
  });
  const [selected, setSelected] = useState<string | null>(null);

  const items = useMemo(() => {
    const list: CalendarItem[] = [];
    const client = (id: string) => {
      const c = findClient(state, id);
      return c?.brandName || c?.legalName || '';
    };
    for (const t of state.tasks) {
      if (!t.dueDate || (who === 'mine' && !isMyTask(t, actor.id))) continue;
      const project = state.projects.find(p => p.id === t.projectId);
      list.push({
        id: `t-${t.id}`,
        kind: 'task',
        day: t.dueDate.slice(0, 10),
        title: t.title,
        detail: project ? `${client(project.clientId)} · ${project.name}` : '',
        late: dueState(t.dueDate, t.status) === 'overdue',
        done: t.status === 'completed',
        open: () => onTask(t.id),
      });
    }
    for (const p of state.projects) {
      if (who === 'mine' && p.pmId !== actor.id && p.createdBy !== actor.id) continue;
      if (p.dueDate) {
        list.push({
          id: `d-${p.id}`,
          kind: 'deadline',
          day: p.dueDate.slice(0, 10),
          title: p.name,
          detail: client(p.clientId),
          late: dueState(p.dueDate, p.status) === 'overdue',
          done: p.status === 'completed',
          open: () => onProject(p.id),
        });
      }
      if (p.plannedStart) {
        list.push({
          id: `s-${p.id}`,
          kind: 'start',
          day: p.plannedStart.slice(0, 10),
          title: p.name,
          detail: client(p.clientId),
          late: false,
          done: Boolean(p.startedAt),
          open: () => onProject(p.id),
        });
      }
    }
    const byDay = new Map<string, CalendarItem[]>();
    for (const item of list) {
      if (!shown[item.kind]) continue;
      byDay.set(item.day, [...(byDay.get(item.day) ?? []), item]);
    }
    return byDay;
  }, [state, actor.id, who, shown, onTask, onProject]);

  const days = monthGrid(cursor.year, cursor.month);
  const monthName = new Date(cursor.year, cursor.month, 1).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
  });
  const move = (delta: number) => {
    const d = new Date(cursor.year, cursor.month + delta, 1);
    setCursor({ year: d.getFullYear(), month: d.getMonth() });
    setSelected(null);
  };
  const todayKey = localDay(today);
  const monthDays = days.filter(d => d.getMonth() === cursor.month);
  const agenda = monthDays.map(d => localDay(d)).filter(k => items.has(k));
  const selectedItems = selected ? (items.get(selected) ?? []) : [];

  const chip = (item: CalendarItem) => {
    const Icon = KIND_ICON[item.kind];
    return (
      <button
        type="button"
        key={item.id}
        className={`${styles.calItem} ${styles[`cal_${item.kind}`]} ${item.late ? styles.calLate : ''} ${item.done ? styles.calDone : ''}`}
        title={`${KIND_LABEL[item.kind]}: ${item.title}${item.detail ? ` (${item.detail})` : ''}${item.late ? ' · overdue' : ''}`}
        onClick={item.open}
      >
        <Icon size={11} />
        <span>{item.title}</span>
      </button>
    );
  };

  return (
    <>
      <PageHeading title="Calendar" sub="Task due dates, project deadlines and planned starts." />

      <div className={styles.filters}>
        <div className={styles.calNav}>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Previous month"
            onClick={() => move(-1)}
          >
            <ChevronLeft size={17} />
          </button>
          <button
            type="button"
            className={styles.textLink}
            onClick={() => {
              setCursor({ year: today.getFullYear(), month: today.getMonth() });
              setSelected(todayKey);
            }}
          >
            Today
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Next month"
            onClick={() => move(1)}
          >
            <ChevronRight size={17} />
          </button>
          <h2>{monthName}</h2>
        </div>
        <div className={styles.calKinds} role="group" aria-label="Show">
          {(Object.keys(KIND_LABEL) as Kind[]).map(k => (
            <label key={k} className={styles[`cal_${k}`]}>
              <input
                type="checkbox"
                checked={shown[k]}
                onChange={() => setShown(s => ({ ...s, [k]: !s[k] }))}
              />
              {KIND_LABEL[k]}
            </label>
          ))}
        </div>
        <select
          value={who}
          onChange={e => setWho(e.target.value as 'all' | 'mine')}
          aria-label="Whose dates"
        >
          <option value="mine">Mine</option>
          <option value="all">Everyone</option>
        </select>
      </div>

      <Card className={styles.calCard}>
        <div className={styles.calGrid} role="grid" aria-label={monthName}>
          {WEEKDAYS.map(d => (
            <div key={d} className={styles.calWeekday} role="columnheader">
              {d}
            </div>
          ))}
          {days.map(d => {
            const key = localDay(d);
            const list = items.get(key) ?? [];
            const outside = d.getMonth() !== cursor.month;
            return (
              <div
                key={key}
                role="gridcell"
                className={`${styles.calDay} ${outside ? styles.calOutside : ''} ${key === todayKey ? styles.calToday : ''} ${key === selected ? styles.calSelected : ''}`}
              >
                <button
                  type="button"
                  className={styles.calDate}
                  onClick={() => setSelected(key)}
                  aria-label={`${d.toDateString()}, ${list.length} items`}
                >
                  {d.getDate()}
                </button>
                {list.slice(0, PER_DAY).map(chip)}
                {list.length > PER_DAY && (
                  <button type="button" className={styles.calMore} onClick={() => setSelected(key)}>
                    +{list.length - PER_DAY} more
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Phones: a list of the month's dates instead of the grid. */}
        <div className={styles.calAgenda}>
          {agenda.map(k => (
            <section key={k}>
              <h3>
                {new Date(`${k}T00:00`).toLocaleDateString('en-GB', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                })}
              </h3>
              {(items.get(k) ?? []).map(chip)}
            </section>
          ))}
          {!agenda.length && <p className={styles.muted}>No dates this month.</p>}
        </div>
      </Card>

      {selected && (
        <Card className={styles.calDetail}>
          <h2>
            {new Date(`${selected}T00:00`).toLocaleDateString('en-GB', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
          </h2>
          {selectedItems.length ? (
            <ul>
              {selectedItems.map(item => (
                <li key={item.id}>
                  <button type="button" onClick={item.open}>
                    <span className={`${styles.calTag} ${styles[`cal_${item.kind}`]}`}>
                      {KIND_LABEL[item.kind]}
                    </span>
                    <strong>{item.title}</strong>
                    <small>
                      {item.detail}
                      {item.late ? ' · overdue' : item.done ? ' · done' : ''}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.muted}>Nothing on this day.</p>
          )}
        </Card>
      )}
    </>
  );
}
