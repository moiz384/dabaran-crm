-- Dabaran CRM · email triage: assign a conversation to someone, and colored tags.
-- Run in the Supabase SQL Editor after 0011_email_analyses.sql. Safe to run more than once.
--
-- 1. Assign: any staff member who can read a conversation can give it to a colleague (or take
--    it back). The colleague gets a notification and can read it from then on, even when it's
--    in someone else's mailbox and not linked to a project.
-- 2. Tags: shared, company-wide labels with a color (Urgent, Needs reply…). Everyone sees the
--    same tags on a conversation; any staff member can add new tags, and the person who made
--    a tag (or an Admin) can delete it.
-- 3. "Analyse email" is removed from the CRM: its saved results are deleted.
--
-- The app changes these only through the functions below (rows are read-only for it).

-- ── 1. Assignment ────────────────────────────────────────────────────────────
alter table public.email_threads
 add column if not exists assigned_to uuid references public.profiles(id) on delete set null,
 add column if not exists assigned_by uuid references public.profiles(id) on delete set null,
 add column if not exists assigned_at timestamptz;
create index if not exists email_threads_assigned_idx on public.email_threads (assigned_to)
 where assigned_to is not null;

-- Readable by everyone once linked to a project or client; otherwise by the owners of its
-- mailboxes, people given access to a shared mailbox, and the person it's assigned to.
create or replace function public.can_read_thread(p_thread uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select public.current_role() is not null and (
   exists (select 1 from public.email_threads t
           where t.id = p_thread
             and (t.project_id is not null or t.client_id is not null
                  or t.assigned_to = auth.uid()))
   or exists (select 1 from public.email_thread_sources s
              where s.thread_id = p_thread and public.can_read_mailbox(s.mailbox_id))
 );
$$;

-- Give a conversation to a staff member, or take it back with null.
create or replace function public.assign_email_thread(p_thread uuid, p_member uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
 v_previous uuid;
 v_subject text;
 v_actor text;
begin
 if not public.can_read_thread(p_thread) then
   raise exception 'Conversation not found';
 end if;
 select assigned_to, subject into v_previous, v_subject
   from public.email_threads where id = p_thread;

 if p_member is null then
   update public.email_threads
      set assigned_to = null, assigned_by = null, assigned_at = null
    where id = p_thread;
   return;
 end if;
 if not exists (select 1 from public.profiles where id = p_member and is_active) then
   raise exception 'Staff member not found';
 end if;
 if v_previous is not distinct from p_member then
   return;
 end if;

 update public.email_threads
    set assigned_to = p_member, assigned_by = auth.uid(), assigned_at = now()
  where id = p_thread;

 -- Tell them (not when you take it yourself).
 if p_member is distinct from auth.uid() then
   select nullif(display_name, '') into v_actor from public.profiles where id = auth.uid();
   insert into public.notifications (recipient_id, type, title, message, target_id)
   values (p_member, 'email_assigned', 'Email assigned to you',
           coalesce(v_actor, 'A colleague') || ' assigned you "'
             || coalesce(nullif(v_subject, ''), '(no subject)') || '".',
           p_thread);
 end if;
end $$;
revoke all on function public.assign_email_thread(uuid, uuid) from public, anon;
grant execute on function public.assign_email_thread(uuid, uuid) to authenticated;

-- ── 2. Tags ──────────────────────────────────────────────────────────────────
create table if not exists public.email_tags (
 id uuid primary key default gen_random_uuid(),
 name text not null check (length(btrim(name)) between 1 and 30),
 color text not null
   check (color in ('red', 'orange', 'amber', 'green', 'teal', 'blue', 'violet', 'pink', 'gray')),
 created_by uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default now()
);
create unique index if not exists email_tags_name_key on public.email_tags (lower(btrim(name)));

create table if not exists public.email_thread_tags (
 thread_id uuid not null references public.email_threads(id) on delete cascade,
 tag_id uuid not null references public.email_tags(id) on delete cascade,
 added_by uuid references public.profiles(id) on delete set null,
 added_at timestamptz not null default now(),
 primary key (thread_id, tag_id)
);
create index if not exists email_thread_tags_tag_idx on public.email_thread_tags (tag_id);

-- Starting set.
insert into public.email_tags (name, color)
select v.name, v.color
from (values ('Urgent', 'red'), ('Needs reply', 'blue'), ('Waiting on client', 'amber'),
             ('Follow up', 'violet'), ('Invoice', 'green')) as v(name, color)
where not exists (select 1 from public.email_tags t where lower(t.name) = lower(v.name));

alter table public.email_tags enable row level security;
alter table public.email_thread_tags enable row level security;
revoke insert, update, delete on public.email_tags, public.email_thread_tags from anon, authenticated;
grant select on public.email_tags, public.email_thread_tags to authenticated;

drop policy if exists email_tags_read on public.email_tags;
create policy email_tags_read on public.email_tags for select to authenticated
 using (public.current_role() is not null);
drop policy if exists email_thread_tags_read on public.email_thread_tags;
create policy email_thread_tags_read on public.email_thread_tags for select to authenticated
 using (public.can_read_thread(thread_id));

-- A new tag (or the existing one with that name). Returns its id.
create or replace function public.create_email_tag(p_name text, p_color text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
 if public.current_role() is null then
   raise exception 'Not allowed';
 end if;
 select id into v_id from public.email_tags where lower(btrim(name)) = lower(btrim(p_name));
 if found then
   return v_id;
 end if;
 insert into public.email_tags (name, color, created_by)
 values (btrim(p_name), p_color, auth.uid())
 returning id into v_id;
 return v_id;
end $$;
revoke all on function public.create_email_tag(text, text) from public, anon;
grant execute on function public.create_email_tag(text, text) to authenticated;

-- Delete a tag everywhere: whoever made it, or an Admin.
create or replace function public.delete_email_tag(p_tag uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not exists (select 1 from public.email_tags
                where id = p_tag
                  and (created_by = auth.uid() or public.current_role() = 'admin')) then
   raise exception 'Only the person who made this tag, or an Admin, can delete it';
 end if;
 delete from public.email_tags where id = p_tag;
end $$;
revoke all on function public.delete_email_tag(uuid) from public, anon;
grant execute on function public.delete_email_tag(uuid) to authenticated;

-- Put a tag on a conversation (p_on = true) or take it off.
create or replace function public.set_email_thread_tag(p_thread uuid, p_tag uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not public.can_read_thread(p_thread) then
   raise exception 'Conversation not found';
 end if;
 if not p_on then
   delete from public.email_thread_tags where thread_id = p_thread and tag_id = p_tag;
   return;
 end if;
 if not exists (select 1 from public.email_tags where id = p_tag) then
   raise exception 'Tag not found';
 end if;
 insert into public.email_thread_tags (thread_id, tag_id, added_by)
 values (p_thread, p_tag, auth.uid())
 on conflict do nothing;
end $$;
revoke all on function public.set_email_thread_tag(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_email_thread_tag(uuid, uuid, boolean) to authenticated;

-- ── 3. The conversation list, with assignment and tags ──────────────────────
-- Recreated (not replaced) because email_threads has new columns.
drop view if exists public.email_thread_list;
create view public.email_thread_list with (security_invoker = true) as
select t.*,
 coalesce((select array_agg(distinct s.mailbox_id) from public.email_thread_sources s
           where s.thread_id = t.id), '{}') as mailbox_ids,
 exists (select 1 from public.email_messages m
         join public.email_message_sources ms on ms.message_id = m.id
         where m.thread_id = t.id and ms.is_unread
           and (exists (select 1 from public.mailboxes b
                        where b.id = ms.mailbox_id and b.owner_id = auth.uid())
                or exists (select 1 from public.mailbox_permissions p
                           where p.mailbox_id = ms.mailbox_id and p.member_id = auth.uid()
                             and p.can_read))) as is_unread,
 coalesce((select array_agg(distinct l order by l)
           from public.email_messages m
           join public.email_message_sources ms on ms.message_id = m.id,
           unnest(ms.label_ids) l
           where m.thread_id = t.id
             and (exists (select 1 from public.mailboxes b
                          where b.id = ms.mailbox_id and b.owner_id = auth.uid())
                  or exists (select 1 from public.mailbox_permissions p
                             where p.mailbox_id = ms.mailbox_id and p.member_id = auth.uid()
                               and p.can_read))), '{}') as my_labels,
 coalesce((select array_agg(tt.tag_id order by tt.added_at) from public.email_thread_tags tt
           where tt.thread_id = t.id), '{}') as tag_ids
from public.email_threads t;
grant select on public.email_thread_list to authenticated;

-- ── 4. Analyse email is gone ─────────────────────────────────────────────────
drop table if exists public.email_analyses;
