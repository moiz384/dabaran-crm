/**
 * Due-date reminders, once a day (Vercel cron at 9:00 Pakistan time → /api/cron/due-reminders).
 * Who gets what is decided by planDueReminders (shared); this reads the tasks, records each
 * reminder in task_reminders (0023) and turns it into notifications, which then go out as
 * email alerts like any other. Running it twice in a day sends nothing new.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, companyToday, planDueReminders } from '@dabaran/shared';

type Row = Record<string, any>;

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export interface DueRemindersResult {
  today: string;
  /** Reminders recorded this run. */
  reminders: number;
  /** Notifications created this run. */
  notifications: number;
}

export async function sendDueReminders(
  db: SupabaseClient,
  now = new Date(),
): Promise<DueRemindersResult> {
  const today = companyToday(now);
  // Open tasks due between three days ago (overdue catch-up) and tomorrow.
  const tasks = (check(
    await db
      .from('tasks')
      .select('id, title, status, due_date, assignee_id, project_id')
      .neq('status', 'completed')
      .gte('due_date', addDays(today, -3))
      .lte('due_date', addDays(today, 1)),
  ) ?? []) as Row[];
  if (!tasks.length) return { today, reminders: 0, notifications: 0 };

  const projectIds = [...new Set(tasks.map(t => t.project_id as string))];
  const taskIds = tasks.map(t => t.id as string);
  const [projects, profiles, sent] = await Promise.all([
    db.from('projects').select('id, pm_id').in('id', projectIds),
    db.from('profiles').select('id, display_name, is_active'),
    db.from('task_reminders').select('task_id, kind, due_date').in('task_id', taskIds),
  ]);
  const people = (check(profiles) ?? []) as Row[];

  const plan = planDueReminders({
    today,
    tasks: tasks.map(t => ({
      id: t.id,
      title: t.title,
      status: t.status,
      dueDate: t.due_date,
      assigneeId: t.assignee_id,
      projectId: t.project_id,
    })),
    pmByProject: new Map(((check(projects) ?? []) as Row[]).map(p => [p.id, p.pm_id ?? null])),
    names: new Map(people.map(p => [p.id, p.display_name || 'the assignee'])),
    active: new Set(people.filter(p => p.is_active).map(p => p.id as string)),
    sent: new Set(((check(sent) ?? []) as Row[]).map(r => `${r.task_id}|${r.kind}|${r.due_date}`)),
  });

  let reminders = 0;
  let notifications = 0;
  for (const r of plan) {
    // Record it first: if another run got there already, nothing comes back and we skip it.
    const claimed = (check(
      await db
        .from('task_reminders')
        .upsert(
          { task_id: r.taskId, kind: r.kind, due_date: r.dueDate },
          { onConflict: 'task_id,kind,due_date', ignoreDuplicates: true },
        )
        .select('task_id'),
    ) ?? []) as Row[];
    if (!claimed.length) continue;
    reminders++;
    if (!r.notices.length) continue;
    // An unread reminder about the same task is out of date now.
    check(
      await db
        .from('notifications')
        .update({ resolved_at: now.toISOString() })
        .eq('target_id', r.taskId)
        .eq('type', 'task_due')
        .is('read_at', null)
        .is('resolved_at', null),
    );
    check(
      await db.from('notifications').insert(
        r.notices.map(n => ({
          recipient_id: n.recipientId,
          type: 'task_due',
          title: n.title,
          message: n.message,
          target_id: r.taskId,
        })),
      ),
    );
    notifications += r.notices.length;
  }
  return { today, reminders, notifications };
}
