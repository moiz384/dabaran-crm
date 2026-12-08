-- Dabaran CRM · each person's own mail, imported when they sign in.
-- Run in the Supabase SQL Editor after 0007_gmail_sync.sql. Safe to run more than once.
--
-- Changes from 0006/0007:
--   1. Nobody reads other people's mail any more, Admins included. A conversation is readable
--      by everyone once it's linked to a project or client; otherwise only by the owners of
--      the mailboxes it's in, and by people given access to a shared mailbox.
--   2. A personal mailbox is connected only once its owner has signed in to the CRM (and is
--      in a CRM group). Their mail is then imported from their own Inbox.
--   3. One-time clean-up: mail already copied for people who haven't signed in is removed
--      from the CRM. Nothing changes in anyone's Gmail.

-- ── 1. Who can read ──────────────────────────────────────────────────────────
create or replace function public.can_read_mailbox(p_mailbox uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select public.current_role() is not null and (
   exists (select 1 from public.mailboxes m where m.id = p_mailbox and m.owner_id = auth.uid())
   or exists (select 1 from public.mailbox_permissions p
              where p.mailbox_id = p_mailbox and p.member_id = auth.uid() and p.can_read)
 );
$$;

create or replace function public.can_read_thread(p_thread uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select public.current_role() is not null and (
   exists (select 1 from public.email_threads t
           where t.id = p_thread and (t.project_id is not null or t.client_id is not null))
   or exists (select 1 from public.email_thread_sources s
              where s.thread_id = p_thread and public.can_read_mailbox(s.mailbox_id))
 );
$$;

-- ── 2. Personal mailboxes for people who have signed in ─────────────────────
create or replace function public.ensure_staff_mailboxes(p_domain text)
returns void language plpgsql security definer set search_path = '' as $$
begin
 insert into public.mailboxes (provider, address, display_name, kind, owner_id, connection_status)
 select 'google', d.email, d.full_name, 'personal', p.id, 'connected'
 from public.staff_directory d
 join public.profiles p on p.email = d.email and p.is_active
 where d.email like '%@' || lower(p_domain) and d.crm_role is not null and not d.suspended
 on conflict (provider, address) do update
   set display_name = excluded.display_name,
       owner_id = excluded.owner_id,
       connection_status = case when public.mailboxes.connection_status = 'disconnected'
                                then 'connected' else public.mailboxes.connection_status end;

 update public.mailboxes m set connection_status = 'disconnected'
 where m.kind = 'personal' and m.address like '%@' || lower(p_domain)
   and m.connection_status <> 'disconnected'
   and not exists (select 1 from public.staff_directory d
                   join public.profiles p on p.email = d.email and p.is_active
                   where d.email = m.address and d.crm_role is not null and not d.suspended);
end $$;

-- ── 3. Remove a mailbox and its copies ───────────────────────────────────────
-- Emails another connected mailbox also holds stay; the rest leave the CRM.
create or replace function public.purge_mailbox(p_mailbox uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
 v_threads uuid[];
 t uuid;
begin
 select coalesce(array_agg(distinct thread_id), '{}') into v_threads
 from public.email_thread_sources where mailbox_id = p_mailbox;

 delete from public.email_message_sources where mailbox_id = p_mailbox;
 delete from public.email_messages m
 where m.thread_id = any(v_threads)
   and not exists (select 1 from public.email_message_sources s where s.message_id = m.id);
 delete from public.email_thread_sources where mailbox_id = p_mailbox;
 delete from public.email_threads t2
 where t2.id = any(v_threads)
   and not exists (select 1 from public.email_messages m where m.thread_id = t2.id);
 delete from public.mailbox_permissions where mailbox_id = p_mailbox;
 delete from public.mailboxes where id = p_mailbox;

 -- Conversations other mailboxes still share: bring their summaries up to date.
 for t in select id from public.email_threads where id = any(v_threads) loop
   perform public.refresh_email_thread(t);
 end loop;
end $$;

revoke all on function public.purge_mailbox(uuid) from public, anon, authenticated;
grant execute on function public.purge_mailbox(uuid) to service_role;
revoke all on function public.ensure_staff_mailboxes(text) from public, anon, authenticated;
grant execute on function public.ensure_staff_mailboxes(text) to service_role;

-- ── 4. One-time clean-up ─────────────────────────────────────────────────────
-- Personal mailboxes whose owner has never signed in (or no longer has CRM access).
do $$
declare b record;
begin
 for b in
   select m.id from public.mailboxes m
   where m.kind = 'personal'
     and not exists (select 1 from public.profiles p where p.email = m.address and p.is_active)
 loop
   perform public.purge_mailbox(b.id);
 end loop;
end $$;
