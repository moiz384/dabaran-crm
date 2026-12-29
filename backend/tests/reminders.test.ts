/** Due-date reminders against a fake database. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sendDueReminders } from '../src/jobs/dueReminders';

type Row = Record<string, any>;

/** Just enough of the Supabase query builder for the reminders job. */
function fakeDb(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    let action: { kind: 'update' | 'insert' | 'upsert'; rows: Row[]; key?: string[] } | null = null;
    const q: Record<string, unknown> = {};
    q.select = () => q;
    q.update = (c: Row) => ((action = { kind: 'update', rows: [c] }), q);
    q.insert = (rows: Row[]) => ((action = { kind: 'insert', rows }), q);
    q.upsert = (row: Row, o: { onConflict: string }) => (
      (action = { kind: 'upsert', rows: [row], key: o.onConflict.split(',') }),
      q
    );
    q.is = (k: string, v: unknown) => (filters.push(r => (r[k] ?? null) === v), q);
    q.eq = (k: string, v: unknown) => (filters.push(r => r[k] === v), q);
    q.neq = (k: string, v: unknown) => (filters.push(r => r[k] !== v), q);
    q.gte = (k: string, v: string) => (filters.push(r => r[k] != null && r[k] >= v), q);
    q.lte = (k: string, v: string) => (filters.push(r => r[k] != null && r[k] <= v), q);
    q.in = (k: string, vs: unknown[]) => (filters.push(r => vs.includes(r[k])), q);
    q.then = (resolve: (v: unknown) => void) => {
      const rows = (tables[table] ??= []);
      if (action?.kind === 'insert') {
        rows.push(...action.rows.map(r => ({ read_at: null, resolved_at: null, ...r })));
        return resolve({ data: null, error: null });
      }
      if (action?.kind === 'upsert') {
        const [row] = action.rows;
        const key = action.key!;
        if (rows.some(r => key.every(k => r[k] === row[k])))
          return resolve({ data: [], error: null });
        rows.push({ ...row });
        return resolve({ data: [{ ...row }], error: null });
      }
      const hit = rows.filter(r => filters.every(f => f(r)));
      if (action?.kind === 'update') for (const r of hit) Object.assign(r, action.rows[0]);
      resolve({ data: hit.map(r => ({ ...r })), error: null });
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

// 2026-12-15 08:00 UTC = 13:00 in Pakistan, so "today" is 15 Dec there.
const NOW = new Date('2026-12-15T08:00:00Z');

function setup() {
  const task = (id: string, due: string | null, status = 'in_progress', assignee = 'erika') => ({
    id,
    title: `Task ${id}`,
    status,
    due_date: due,
    assignee_id: assignee,
    project_id: 'p1',
  });
  return {
    tasks: [
      task('tomorrow', '2026-12-16'),
      task('today', '2026-12-15'),
      task('late', '2026-12-14'),
      task('done', '2026-12-14', 'completed'),
      task('old', '2026-12-01'),
      task('later', '2026-12-20'),
      task('gone', '2026-12-15', 'todo', 'left'),
    ],
    projects: [{ id: 'p1', pm_id: 'ayra' }],
    profiles: [
      { id: 'erika', display_name: 'Erika Moore', is_active: true },
      { id: 'ayra', display_name: 'Ayra Khan', is_active: true },
      { id: 'left', display_name: 'Left', is_active: false },
    ],
    task_reminders: [] as Row[],
    notifications: [] as Row[],
  };
}

test('reminders: tomorrow, today and overdue, to the right people, once', async () => {
  const tables = setup();
  const db = fakeDb(tables);
  const first = await sendDueReminders(db, NOW);
  assert.equal(first.today, '2026-12-15');
  // tomorrow, today, late, gone (recorded but nobody active to tell).
  assert.equal(first.reminders, 4);
  const got = tables.notifications.map(n => `${n.recipient_id}:${n.title}:${n.target_id}`).sort();
  assert.deepEqual(got, [
    'ayra:Task overdue:late',
    'erika:Due today:today',
    'erika:Due tomorrow:tomorrow',
    'erika:Task overdue:late',
  ]);
  const pm = tables.notifications.find(n => n.recipient_id === 'ayra');
  assert.equal(
    pm?.message,
    '"Task late" (Erika Moore) was due 14 Dec 2026 and isn\'t completed yet.',
  );
  assert.ok(tables.notifications.every(n => n.type === 'task_due'));

  // Again the same day: nothing new.
  const again = await sendDueReminders(db, NOW);
  assert.equal(again.reminders, 0);
  assert.equal(tables.notifications.length, 4);

  // Next day: "tomorrow" is now due today; its unread "Due tomorrow" is replaced.
  const next = await sendDueReminders(db, new Date('2026-12-16T05:00:00Z'));
  assert.ok(next.reminders >= 1);
  const forTomorrow = tables.notifications.filter(n => n.target_id === 'tomorrow');
  assert.deepEqual(
    forTomorrow.map(n => [n.title, n.resolved_at === null]),
    [
      ['Due tomorrow', false],
      ['Due today', true],
    ],
  );
});

test('reminders: moving the due date starts them again', async () => {
  const tables = setup();
  const db = fakeDb(tables);
  await sendDueReminders(db, NOW);
  tables.tasks.find(t => t.id === 'today')!.due_date = '2026-12-16';
  await sendDueReminders(db, NOW);
  const forTask = tables.notifications.filter(n => n.target_id === 'today').map(n => n.title);
  assert.deepEqual(forTask, ['Due today', 'Due tomorrow']);
});
