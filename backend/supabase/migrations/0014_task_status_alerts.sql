-- Dabaran CRM · notify the people on a task when its status changes.
-- Run in the Supabase SQL Editor after 0013_notification_emails.sql. Safe to run more than once.
--
-- Who: the task's assignee, the person who created it, and the project's PM; never the person
-- who made the change. Each gets a "task_updated" notification (and so an email alert, 0013).
-- If the status changes again before they've read the earlier one, the earlier one is replaced,
-- so people get one up-to-date alert instead of a pile.

create or replace function public.task_status_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
 v_actor uuid := auth.uid();
 v_actor_name text;
 v_pm uuid;
 -- Same words as the app: To do, In progress, Blocked, Completed.
 v_from text := case old.status when 'todo' then 'To do' when 'in_progress' then 'In progress'
                else initcap(old.status::text) end;
 v_to text := case new.status when 'todo' then 'To do' when 'in_progress' then 'In progress'
              else initcap(new.status::text) end;
begin
 if tg_op = 'INSERT' then
   insert into public.task_activity(task_id, actor_id, kind, message)
   values (new.id, new.created_by, 'created', 'Task created');
   if new.assignee_id <> new.created_by then
     insert into public.notifications(recipient_id, type, title, message, target_id)
     values (new.assignee_id, 'task_assigned', 'New task assigned', new.title, new.id);
   end if;
 elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
   insert into public.task_activity(task_id, actor_id, kind, message)
   values (new.id, v_actor, 'status_changed', 'Status changed to ' || new.status::text);

   select nullif(display_name, '') into v_actor_name from public.profiles where id = v_actor;
   select pm_id into v_pm from public.projects where id = new.project_id;

   -- The earlier, still-unread status alert for this task is out of date.
   update public.notifications
      set resolved_at = now()
    where target_id = new.id and type = 'task_updated'
      and read_at is null and resolved_at is null;

   insert into public.notifications(recipient_id, type, title, message, target_id)
   select distinct r.id,
          'task_updated',
          case when new.status = 'completed' then 'Task completed' else 'Task status changed' end,
          coalesce(v_actor_name, 'Someone') || ' moved "' || new.title || '" from '
            || v_from || ' to ' || v_to || '.',
          new.id
   from (values (new.assignee_id), (new.created_by), (v_pm)) as r(id)
   join public.profiles p on p.id = r.id and p.is_active
   where r.id is not null and r.id is distinct from v_actor;
 end if;
 return new;
end $$;
