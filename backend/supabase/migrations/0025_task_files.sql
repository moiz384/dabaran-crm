-- Dabaran CRM · files and links on tasks, stored in the company's shared Google Drive.
-- Run in the Supabase SQL Editor after 0024_task_review.sql. Safe to run more than once.
--
-- Files picked in a task are uploaded by the server straight into the shared drive
-- "Dabaran CRM" (a folder per project, and one per task inside it). The CRM keeps the list:
--   task_files    → what's on each task: Drive files, and plain links (a live guest post, a Sheet…)
--                   Everyone can see them; anyone can add; whoever added one, the project's PM
--                   and Admins / Senior PMs can remove it. Adding and removing is in the task history.
--   drive_uploads → uploads in progress (Google's upload address is private to the server)
--   drive_folders → which Drive folder belongs to which project and task (server only)

create table if not exists public.task_files (
 id uuid primary key default gen_random_uuid(),
 task_id uuid not null references public.tasks(id) on delete cascade,
 kind text not null check (kind in ('drive', 'link')),
 name text not null check (btrim(name) <> '' and length(name) <= 300),
 url text not null check (url ~* '^https://' and length(url) <= 2000),
 drive_file_id text,
 mime_type text,
 size_bytes bigint check (size_bytes is null or size_bytes >= 0),
 added_by uuid not null default auth.uid() references public.profiles(id),
 created_at timestamptz not null default now()
);
create index if not exists task_files_task_idx on public.task_files(task_id, created_at);
alter table public.task_files enable row level security;

drop policy if exists task_files_read on public.task_files;
create policy task_files_read on public.task_files for select to authenticated
 using (public.current_role() is not null);
drop policy if exists task_files_add on public.task_files;
create policy task_files_add on public.task_files for insert to authenticated
 with check (public.current_role() is not null and added_by = auth.uid());
drop policy if exists task_files_remove on public.task_files;
create policy task_files_remove on public.task_files for delete to authenticated
 using (added_by = auth.uid() or public.is_manager()
        or exists (select 1 from public.tasks t join public.projects p on p.id = t.project_id
                   where t.id = task_id and p.pm_id = auth.uid()));
grant select, insert, delete on public.task_files to authenticated;

-- "Added Report.pdf." / "Removed Report.pdf." in the task's history.
create or replace function public.log_task_file() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if tg_op = 'INSERT' then
   insert into public.task_activity (task_id, actor_id, kind, message)
   values (new.task_id, new.added_by, 'edited',
           case when new.kind = 'link' then 'Added a link: ' else 'Added a file: ' end || new.name);
   return new;
 end if;
 -- Not when the whole task is being deleted.
 if auth.uid() is not null and exists (select 1 from public.tasks where id = old.task_id) then
   insert into public.task_activity (task_id, actor_id, kind, message)
   values (old.task_id, auth.uid(), 'edited', 'Removed ' || old.name);
 end if;
 return old;
end $$;
drop trigger if exists log_task_file on public.task_files;
create trigger log_task_file after insert or delete on public.task_files
for each row execute function public.log_task_file();

create table if not exists public.drive_uploads (
 id uuid primary key default gen_random_uuid(),
 task_id uuid not null references public.tasks(id) on delete cascade,
 session_url text not null,
 name text not null,
 mime_type text not null,
 size_bytes bigint not null check (size_bytes > 0),
 created_by uuid not null references public.profiles(id) on delete cascade,
 created_at timestamptz not null default now()
);
alter table public.drive_uploads enable row level security;
revoke all on public.drive_uploads from anon, authenticated;

create table if not exists public.drive_folders (
 key text primary key, -- 'project:<id>' or 'task:<id>'
 folder_id text not null,
 created_at timestamptz not null default now()
);
alter table public.drive_folders enable row level security;
revoke all on public.drive_folders from anon, authenticated;
