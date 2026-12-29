-- Dabaran CRM · due-date reminders.
-- Run in the Supabase SQL Editor after 0022_comment_mentions.sql. Safe to run more than once.
--
-- Every day at 9:00 Pakistan time (Vercel cron → /api/cron/due-reminders):
--   the day before a task is due → its assignee gets "Due tomorrow"
--   on the due date              → its assignee gets "Due today"
--   the day after, not completed → its assignee and the project's PM get "Task overdue"
-- They're ordinary notifications (type task_due): the bell, and email alerts (0013).
-- This table remembers what was sent, so each reminder goes out once per task and due date;
-- moving the due date starts them again. Written only by the server job.

create table if not exists public.task_reminders (
 task_id uuid not null references public.tasks(id) on delete cascade,
 kind text not null check (kind in ('due_tomorrow', 'due_today', 'overdue')),
 due_date date not null,
 sent_at timestamptz not null default now(),
 primary key (task_id, kind, due_date)
);
alter table public.task_reminders enable row level security;
revoke all on public.task_reminders from anon, authenticated;
