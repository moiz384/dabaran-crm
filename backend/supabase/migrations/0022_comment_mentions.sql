-- Dabaran CRM · notifications for task comments and @mentions.
-- Run in the Supabase SQL Editor after 0021_shared_mailbox_access.sql. Safe to run more than once.
--
-- When someone comments on a task:
--   • everyone they @mention gets "mentioned you" (task_mention), even if they're not on the task;
--   • the others on the task get "new comment" (task_comment): its assignee, creator, the
--     project's PM, and anyone who commented on it before.
-- Never the writer, and nobody twice. Both show in the bell and go out as email alerts (0013).
-- Mentions are stored in the comment as @[Name](member id) and shown as "@Name".

create or replace function public.notify_task_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
 v_task public.tasks%rowtype;
 v_pm uuid;
 v_actor text;
 v_text text;
 v_mentioned uuid[];
begin
 if new.kind <> 'comment' then return new; end if;
 select * into v_task from public.tasks where id = new.task_id;
 if not found then return new; end if;
 select pm_id into v_pm from public.projects where id = v_task.project_id;
 v_actor := coalesce((select nullif(display_name, '') from public.profiles
                      where id = new.actor_id), 'Someone');

 -- The comment as plain text ("@Ayra Khan"), on one line, at most 160 characters.
 v_text := btrim(regexp_replace(
   regexp_replace(new.message, '@\[([^]]{1,80})\]\([A-Za-z0-9-]{1,64}\)', '@\1', 'g'),
   '\s+', ' ', 'g'));
 if length(v_text) > 160 then v_text := rtrim(left(v_text, 159)) || '…'; end if;

 -- Active staff mentioned by id (only well-formed ids, so a typo can't break the comment).
 select coalesce(array_agg(distinct p.id), '{}') into v_mentioned
 from regexp_matches(new.message,
        '@\[[^]]{1,80}\]\(([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\)',
        'g') as m(x)
 join public.profiles p on p.id = (m.x[1])::uuid and p.is_active
 where p.id <> new.actor_id;

 insert into public.notifications (recipient_id, type, title, message, target_id)
 select r, 'task_mention', v_actor || ' mentioned you', '"' || v_task.title || '": ' || v_text,
        v_task.id
 from unnest(v_mentioned) as r;

 insert into public.notifications (recipient_id, type, title, message, target_id)
 select distinct p.id, 'task_comment', 'New comment',
        v_actor || ' on "' || v_task.title || '": ' || v_text, v_task.id
 from (
   select v_task.assignee_id as id
   union select v_task.created_by
   union select v_pm
   union select a.actor_id from public.task_activity a
         where a.task_id = v_task.id and a.kind = 'comment' and a.id <> new.id
 ) r
 join public.profiles p on p.id = r.id and p.is_active
 where p.id <> new.actor_id and not (p.id = any(v_mentioned));

 return new;
end $$;

drop trigger if exists notify_task_comment on public.task_activity;
create trigger notify_task_comment after insert on public.task_activity
for each row execute function public.notify_task_comment();
