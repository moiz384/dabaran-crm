-- Dabaran CRM · task types and the review steps (SEO first).
-- Run in the Supabase SQL Editor after 0023_due_reminders.sql. Safe to run more than once.
--
-- Review steps, on every task:
--   To do → In progress → In review → (Changes requested → back to work) → QA approved
--   → Sent to client → Completed (the client approved it)
-- On SEO projects the review is required: SEO Executives (Production) submit their work for
-- review, and the project's PM (SEO Manager) or a Senior PM approves it. Other departments
-- can use the same steps but don't have to.
-- Who hears about it:
--   In review         → the project's PM and whoever created the task ("Ready for review");
--                       Senior PMs in the project's department when it has no PM
--   Changes requested → the assignee
--   QA approved       → every Senior PM in the project's department ("Ready for client"),
--                       and the assignee ("QA approved")
-- SEO tasks also get a type (Keyword research, Link building → Guest post, …).

-- ── New statuses ─────────────────────────────────────────────────────────────
alter type public.task_status add value if not exists 'in_review';
alter type public.task_status add value if not exists 'changes_requested';
alter type public.task_status add value if not exists 'qa_approved';
alter type public.task_status add value if not exists 'sent_to_client';

-- ── Task type (same lists as SEO_TASK_TYPES / LINK_BUILDING_TYPES in the app) ──
alter table public.tasks
 add column if not exists task_type text,
 add column if not exists task_subtype text;
alter table public.tasks drop constraint if exists tasks_task_type_valid;
alter table public.tasks add constraint tasks_task_type_valid check (
 task_type is null or task_type in ('keyword_research', 'seo_audit', 'on_page', 'meta_tags',
   'sitemap', 'link_building', 'weekly_report', 'technical_fixes'));
alter table public.tasks drop constraint if exists tasks_task_subtype_valid;
alter table public.tasks add constraint tasks_task_subtype_valid check (
 task_subtype is null or (task_type = 'link_building' and task_subtype in ('editorial', 'pr',
   'guest_post', 'link_insertion', 'directory', 'ugc', 'link_exchange', 'paid_link')));

-- "In review", "QA approved"… as the app shows them.
create or replace function public.task_status_words(p_status text) returns text
language sql immutable set search_path = '' as $$
 select case p_status
   when 'todo' then 'To do' when 'in_progress' then 'In progress' when 'blocked' then 'Blocked'
   when 'in_review' then 'In review' when 'changes_requested' then 'Changes requested'
   when 'qa_approved' then 'QA approved' when 'sent_to_client' then 'Sent to client'
   when 'completed' then 'Completed' else initcap(replace(p_status, '_', ' ')) end;
$$;

-- ── On SEO projects, Executives submit for review; Managers approve ───────────
create or replace function public.guard_task_review() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
 v_category text;
begin
 if auth.uid() is null or new.status is not distinct from old.status then return new; end if;
 if new.status::text in ('changes_requested', 'qa_approved', 'sent_to_client', 'completed')
    and public.current_role()::text = 'production' then
   select category into v_category from public.projects where id = new.project_id;
   if v_category = 'SEO' then
     raise exception 'On SEO projects the work is reviewed first: submit it for review and the project''s manager will approve it';
   end if;
 end if;
 return new;
end $$;
drop trigger if exists guard_task_review on public.tasks;
create trigger guard_task_review before update of status on public.tasks
for each row execute function public.guard_task_review();

-- ── Status alerts (replaces 0014's version) ──────────────────────────────────
create or replace function public.task_status_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
 v_actor uuid := auth.uid();
 v_actor_name text;
 v_pm uuid;
 v_category text;
 v_status text;
 v_title text;
 v_message text;
begin
 if tg_op = 'INSERT' then
   insert into public.task_activity(task_id, actor_id, kind, message)
   values (new.id, new.created_by, 'created', 'Task created');
   if new.assignee_id <> new.created_by then
     insert into public.notifications(recipient_id, type, title, message, target_id)
     values (new.assignee_id, 'task_assigned', 'New task assigned', new.title, new.id);
   end if;
 elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
   v_status := new.status::text;
   insert into public.task_activity(task_id, actor_id, kind, message)
   values (new.id, v_actor, 'status_changed',
           'Status changed to ' || public.task_status_words(v_status));

   select coalesce(nullif(display_name, ''), 'Someone') into v_actor_name
     from public.profiles where id = v_actor;
   v_actor_name := coalesce(v_actor_name, 'Someone');
   select pm_id, category into v_pm, v_category from public.projects where id = new.project_id;

   v_title := case v_status
     when 'in_review' then 'Ready for review'
     when 'changes_requested' then 'Changes requested'
     when 'qa_approved' then 'Ready for client'
     when 'sent_to_client' then 'Sent to client'
     when 'completed' then 'Task completed'
     else 'Task status changed' end;
   v_message := case v_status
     when 'in_review' then v_actor_name || ' submitted "' || new.title || '" for review.'
     when 'changes_requested' then v_actor_name || ' asked for changes on "' || new.title || '".'
     when 'qa_approved' then v_actor_name || ' approved "' || new.title || '". It''s ready to send to the client.'
     when 'sent_to_client' then v_actor_name || ' sent "' || new.title || '" to the client.'
     else v_actor_name || ' moved "' || new.title || '" from '
          || public.task_status_words(old.status::text) || ' to '
          || public.task_status_words(v_status) || '.' end;

   -- The earlier, still-unread status alert for this task is out of date.
   update public.notifications
      set resolved_at = now()
    where target_id = new.id and type = 'task_updated'
      and read_at is null and resolved_at is null;

   -- One alert per person. Approved work goes to the department's Senior PMs to send to the
   -- client ("Ready for client"; everyone else sees "QA approved"); work in review goes to
   -- them too when the project has no PM.
   insert into public.notifications(recipient_id, type, title, message, target_id)
   select r.id, 'task_updated',
          case when v_status = 'qa_approved' and not bool_or(r.sends) then 'QA approved'
               else v_title end,
          v_message, new.id
   from (
     select new.assignee_id as id, false as sends
     union all select new.created_by, false
     union all select v_pm, false
     union all select s.id, true from public.profiles s
      where s.role = 'senior_pm' and s.department = v_category
        and (v_status = 'qa_approved' or (v_status = 'in_review' and v_pm is null))
   ) as r
   join public.profiles p on p.id = r.id and p.is_active
   where r.id is not null and r.id is distinct from v_actor
   group by r.id;
 end if;
 return new;
end $$;

-- Task type changes are part of the task's history.
create or replace function public.log_task_type_edit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null then return new; end if;
 if new.task_type is distinct from old.task_type or new.task_subtype is distinct from old.task_subtype then
   insert into public.task_activity (task_id, actor_id, kind, message)
   values (new.id, auth.uid(), 'edited', 'Changed the task type.');
 end if;
 return new;
end $$;
drop trigger if exists log_task_type_edit on public.tasks;
create trigger log_task_type_edit after update of task_type, task_subtype on public.tasks
for each row execute function public.log_task_type_edit();
