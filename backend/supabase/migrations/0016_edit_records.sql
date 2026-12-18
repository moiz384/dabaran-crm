-- Dabaran CRM · editing projects, tasks and clients after they're created.
-- Run in the Supabase SQL Editor after 0015_mail_import_exclusions.sql. Safe to run more than once.
--
-- Who may edit (the app shows Edit only to them; these rules enforce it):
--   project → Admins, Senior PMs, and the project's own PM. Handing the project to another PM
--             is for Admins and Senior PMs (reassign_project_pm), and is audited.
--   task    → Admins, Senior PMs, the task's assignee and creator, and the project's PM.
--   client  → Admins, Senior PMs, and whoever added the client.
-- Fields that must never change (who created it, which project a task belongs to, when it was
-- received, where a project came from) are refused. Task edits are written to the task's
-- history; a reassigned task notifies the new assignee, and a moved due date notifies the
-- assignee.

-- ── Projects ─────────────────────────────────────────────────────────────────
drop policy if exists projects_edit_manager on public.projects;
drop policy if exists projects_edit on public.projects;
create policy projects_edit on public.projects for update to authenticated
 using (public.is_manager() or pm_id = auth.uid())
 with check (public.is_manager() or pm_id = auth.uid());

create or replace function public.validate_project_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_role public.app_role;
begin
 select role into v_role from public.profiles where id = auth.uid();
 if tg_op = 'INSERT' then
   if new.status <> 'planning' or new.started_at is not null or new.assigned_by is not null
      or new.assigned_at is not null then
     raise exception 'System-controlled project fields must use defaults';
   end if;
   if v_role = 'production' and new.pm_id is not null then
     raise exception 'Production cannot select PM during creation';
   end if;
   if new.pm_id is not null and not exists (select 1 from public.profiles p
                                            where p.id = new.pm_id and p.role = 'pm') then
     raise exception 'Invalid project manager';
   end if;
   if new.pm_id is not null then new.assigned_by = auth.uid(); new.assigned_at = now(); end if;
 elsif tg_op = 'UPDATE' then
   if new.pm_id is distinct from old.pm_id or new.assigned_by is distinct from old.assigned_by
      or new.assigned_at is distinct from old.assigned_at then
     -- coalesce: the setting is NULL unless an assignment function set it.
     if coalesce(current_setting('app.allow_assign_pm', true), '') <> 'true' then
       raise exception 'Project manager assignment requires the assignment function';
     end if;
   end if;
   if new.client_id is distinct from old.client_id or new.created_by is distinct from old.created_by
      or new.received_at is distinct from old.received_at or new.source is distinct from old.source
      or new.portal_payment_id is distinct from old.portal_payment_id
      or new.created_at is distinct from old.created_at then
     raise exception 'The client, creator, received date and source of a project can''t be changed';
   end if;
   if btrim(new.name) = '' then raise exception 'Project name is required'; end if;
   if old.started_at is null and new.status = 'in_progress' then new.started_at = now(); end if;
 end if;
 return new;
end $$;

-- Hand an already-assigned project to another PM (Admins and Senior PMs). Projects still
-- waiting for a PM keep using assign_pending_project_pm.
create or replace function public.reassign_project_pm(p_project_id uuid, p_pm_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old uuid;
begin
 if not public.is_manager() then
   raise exception 'Only Admins and Senior PMs can change a project''s PM';
 end if;
 if not exists (select 1 from public.profiles where id = p_pm_id and role = 'pm' and is_active) then
   raise exception 'Invalid project manager';
 end if;
 select pm_id into v_old from public.projects where id = p_project_id for update;
 if not found then raise exception 'Project not found'; end if;
 if v_old is not distinct from p_pm_id then return; end if;

 perform set_config('app.allow_assign_pm', 'true', true);
 update public.projects set pm_id = p_pm_id, assigned_by = auth.uid(), assigned_at = now()
  where id = p_project_id;
 perform set_config('app.allow_assign_pm', 'false', true);

 update public.notifications set resolved_at = now()
  where target_id = p_project_id and type = 'project_unassigned' and resolved_at is null;
 if p_pm_id is distinct from auth.uid() then
   insert into public.notifications (recipient_id, type, title, message, target_id)
   values (p_pm_id, 'project_assigned', 'Project assigned to you',
           'You are now responsible for the project.', p_project_id);
 end if;
end $$;
revoke all on function public.reassign_project_pm(uuid, uuid) from public, anon;
grant execute on function public.reassign_project_pm(uuid, uuid) to authenticated;

-- ── Tasks ────────────────────────────────────────────────────────────────────
drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks for update to authenticated
 using (public.is_manager() or created_by = auth.uid() or assignee_id = auth.uid()
        or exists (select 1 from public.projects p where p.id = project_id and p.pm_id = auth.uid()))
 with check (public.is_manager() or created_by = auth.uid() or assignee_id = auth.uid()
        or exists (select 1 from public.projects p where p.id = project_id and p.pm_id = auth.uid()));

create or replace function public.guard_task_update() returns trigger
language plpgsql set search_path = '' as $$
begin
 if new.created_by is distinct from old.created_by or new.project_id is distinct from old.project_id
    or new.received_at is distinct from old.received_at
    or new.created_at is distinct from old.created_at then
   raise exception 'The project, creator and received date of a task can''t be changed';
 end if;
 if btrim(new.title) = '' then raise exception 'Task title is required'; end if;
 return new;
end $$;
drop trigger if exists guard_task_update on public.tasks;
create trigger guard_task_update before update on public.tasks
for each row execute function public.guard_task_update();

alter table public.task_activity drop constraint if exists task_activity_kind_check;
alter table public.task_activity add constraint task_activity_kind_check
 check (kind in ('created', 'comment', 'status_changed', 'edited'));

-- "15 Dec 2026", or "no date".
create or replace function public.day_label(p_day date) returns text
language sql immutable set search_path = '' as $$
 select coalesce(to_char(p_day, 'FMDD Mon YYYY'), 'no date');
$$;

-- What changed, in the task's history; reassignment and a moved due date notify people.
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

 if new.assignee_id is distinct from old.assignee_id and new.assignee_id is distinct from v_actor then
   insert into public.notifications (recipient_id, type, title, message, target_id)
   values (new.assignee_id, 'task_assigned', 'New task assigned', new.title, new.id);
 elsif new.due_date is distinct from old.due_date and new.assignee_id is distinct from v_actor then
   insert into public.notifications (recipient_id, type, title, message, target_id)
   values (new.assignee_id, 'task_updated', 'Due date changed',
           v_actor_name || ' moved the due date of "' || new.title || '" to '
             || public.day_label(new.due_date) || '.', new.id);
 end if;
 return new;
end $$;
drop trigger if exists log_task_edit on public.tasks;
create trigger log_task_edit after update of title, assignee_id, due_date, planned_start, priority,
 description, requested_by, purpose on public.tasks
for each row execute function public.log_task_edit();

-- ── Clients ──────────────────────────────────────────────────────────────────
drop policy if exists clients_edit on public.clients;
create policy clients_edit on public.clients for update to authenticated
 using (public.is_manager() or created_by = auth.uid())
 with check (public.is_manager() or created_by = auth.uid());

create or replace function public.guard_client_update() returns trigger
language plpgsql set search_path = '' as $$
begin
 if new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then
   raise exception 'Who added a client can''t be changed';
 end if;
 if btrim(new.legal_name) = '' then raise exception 'Client legal name is required'; end if;
 return new;
end $$;
drop trigger if exists guard_client_update on public.clients;
create trigger guard_client_update before update on public.clients
for each row execute function public.guard_client_update();
