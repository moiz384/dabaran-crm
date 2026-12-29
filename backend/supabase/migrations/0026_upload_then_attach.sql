-- Dabaran CRM · uploaded files wait to be added to the task.
-- Run in the Supabase SQL Editor after 0025_task_files.sql. Safe to run more than once.
--
-- Files are uploaded into the task's folder in the shared drive first; the person then sees
-- each file's Drive link and chooses "Add to the task" (or discards them). Until then the
-- finished upload stays in drive_uploads with its Drive file id and link (server only).

alter table public.drive_uploads
 add column if not exists drive_file_id text,
 add column if not exists web_view_link text,
 add column if not exists completed_at timestamptz;
