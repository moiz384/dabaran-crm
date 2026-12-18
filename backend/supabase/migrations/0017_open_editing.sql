-- Dabaran CRM · editing is open to everyone, with a record of who changed what.
-- Run in the Supabase SQL Editor after 0016_edit_records.sql. Safe to run more than once.
--
-- Every active staff member can edit any project, task or client (including giving a task to
-- someone else). Accountability comes from the record instead of restrictions:
--   tasks    → every change is in the task's history (0016), and the people involved are told
--   projects → "last edited by" on the project page
--   clients  → "last edited by" on the client page
-- Handing a project to another PM stays with Admins and Senior PMs (reassign_project_pm), as
-- part of the PM assignment process; it's audited.
-- Fields that must never change (creator, a task's project, received dates…) stay protected.

-- ── Everyone may edit ────────────────────────────────────────────────────────
drop policy if exists projects_edit on public.projects;
create policy projects_edit on public.projects for update to authenticated
 using (public.current_role() is not null) with check (public.current_role() is not null);

drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks for update to authenticated
 using (public.current_role() is not null) with check (public.current_role() is not null);

drop policy if exists clients_edit on public.clients;
create policy clients_edit on public.clients for update to authenticated
 using (public.current_role() is not null) with check (public.current_role() is not null);

-- ── Last edited by ───────────────────────────────────────────────────────────
alter table public.projects
 add column if not exists updated_by uuid references public.profiles(id) on delete set null,
 add column if not exists updated_at timestamptz;
alter table public.clients
 add column if not exists updated_by uuid references public.profiles(id) on delete set null,
 add column if not exists updated_at timestamptz;

create or replace function public.stamp_editor() returns trigger
language plpgsql set search_path = '' as $$
begin
 -- Only people's edits; system changes (sync, SQL Editor) keep the last person's stamp.
 if auth.uid() is not null then
   new.updated_by := auth.uid();
   new.updated_at := now();
 end if;
 return new;
end $$;
drop trigger if exists stamp_project_editor on public.projects;
create trigger stamp_project_editor before update on public.projects
for each row execute function public.stamp_editor();
drop trigger if exists stamp_client_editor on public.clients;
create trigger stamp_client_editor before update on public.clients
for each row execute function public.stamp_editor();

-- ── Task edits: also tell the person a task was taken from ──────────────────
create or replace function public.log_task_edit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
 v_actor uuid := auth.uid();
 v_actor_name text;
 v_changes text[] := '{}';
 v_line text;
begin
 if v_actor is null then return new; end if; -- system changes aren't someone's edit
 select coalesce(nullif(display_name, ''), 'Someone') into v_actor_name
   from public.profiles where id = v_actor;

 if new.title is distinct from old.title then
   v_changes := v_changes || ('renamed it to "' || new.title || '"');
 end if;
 if new.assignee_id is distinct from old.assignee_id then
   v_changes := v_changes || ('reassigned it to ' || public.profile_name(new.assignee_id));
 end if;
 if new.due_date is distinct from old.due_date then
   v_changes := v_changes || ('moved the due date to ' || public.day_label(new.due_date));
 end if;
 if new.planned_start is distinct from old.planned_start then
   v_changes := v_changes || ('set the planned start to ' || public.day_label(new.planned_start));
 end if;
 if new.priority is distinct from old.priority then
   v_changes := v_changes || ('set the priority to ' || initcap(new.priority::text));
 end if;
 if new.description is distinct from old.description then
   v_changes := v_changes || 'updated the description'::text;
 end if;
 if new.requested_by is distinct from old.requested_by or new.purpose is distinct from old.purpose then
   v_changes := v_changes || 'updated who asked for it and why'::text;
 end if;
 if cardinality(v_changes) = 0 then return new; end if;

 -- The history shows who did it above the line, so it starts with the change itself.
 v_line := array_to_string(v_changes, ', ');
 insert into public.task_activity (task_id, actor_id, kind, message)
 values (new.id, v_actor, 'edited', upper(left(v_line, 1)) || substr(v_line, 2) || '.');

 if new.assignee_id is distinct from old.assignee_id then
   if new.assignee_id is distinct from v_actor then
     insert into public.notifications (recipient_id, type, title, message, target_id)
     values (new.assignee_id, 'task_assigned', 'New task assigned', new.title, new.id);
   end if;
   if old.assignee_id is distinct from v_actor then
     insert into public.notifications (recipient_id, type, title, message, target_id)
     values (old.assignee_id, 'task_updated', 'Task reassigned',
             v_actor_name || ' gave "' || new.title || '" to '
               || public.profile_name(new.assignee_id) || '.', new.id);
   end if;
 elsif new.due_date is distinct from old.due_date and new.assignee_id is distinct from v_actor then
   insert into public.notifications (recipient_id, type, title, message, target_id)
   values (new.assignee_id, 'task_updated', 'Due date changed',
           v_actor_name || ' moved the due date of "' || new.title || '" to '
             || public.day_label(new.due_date) || '.', new.id);
 end if;
 return new;
end $$;
