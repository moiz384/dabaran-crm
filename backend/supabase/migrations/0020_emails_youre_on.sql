-- Dabaran CRM · emails you're on.
-- Run in the Supabase SQL Editor after 0019_linked_accounts.sql. Safe to run more than once.
--
-- You can read a whole conversation in the CRM when you sent, or were on To, Cc or Bcc of, any
-- message in it, even when it's in a colleague's mailbox and not linked to a project. This
-- matters most for people whose own Gmail is kept out of the CRM (0015), such as directors:
-- they still see the conversations they're part of. "You" includes accounts linked to yours
-- (0019). Bcc is only known for mail sent by company staff.
-- Nothing else changes: other people's mail you're not on stays private.

-- ── 1. Who is on each conversation ───────────────────────────────────────────
-- Every address on any of its messages (sender, To, Cc, Bcc), lowercased. Kept up to date by
-- a trigger on email_messages; never read directly by the app.
create table if not exists public.email_thread_people (
 thread_id uuid not null references public.email_threads(id) on delete cascade,
 address text not null,
 primary key (thread_id, address)
);
create index if not exists email_thread_people_address_idx on public.email_thread_people (address);
alter table public.email_thread_people enable row level security;
revoke all on public.email_thread_people from anon, authenticated;

create or replace function public.message_addresses(
 p_from text, p_to jsonb, p_cc jsonb, p_bcc jsonb)
returns setof text language sql immutable set search_path = '' as $$
 select distinct lower(btrim(x)) from (
   select p_from as x
   union all select jsonb_path_query(coalesce(p_to, '[]'), 'lax $[*].email') #>> '{}'
   union all select jsonb_path_query(coalesce(p_cc, '[]'), 'lax $[*].email') #>> '{}'
   union all select jsonb_path_query(coalesce(p_bcc, '[]'), 'lax $[*].email') #>> '{}'
 ) s
 where coalesce(btrim(x), '') <> '';
$$;

-- One conversation's list, rebuilt from the messages it has now.
create or replace function public.rebuild_thread_people(p_thread uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
 delete from public.email_thread_people where thread_id = p_thread;
 -- (While a conversation is being deleted, it's already gone: nothing to rebuild.)
 if not exists (select 1 from public.email_threads where id = p_thread) then return; end if;
 insert into public.email_thread_people (thread_id, address)
 select distinct p_thread, a
 from public.email_messages m,
      public.message_addresses(m.from_address, m.to_addresses, m.cc_addresses,
                               m.bcc_addresses) a
 where m.thread_id = p_thread
 on conflict do nothing;
end $$;

create or replace function public.track_thread_people() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if tg_op = 'INSERT' then
   insert into public.email_thread_people (thread_id, address)
   select new.thread_id, a
   from public.message_addresses(new.from_address, new.to_addresses, new.cc_addresses,
                                 new.bcc_addresses) a
   on conflict do nothing;
   return new;
 end if;
 if tg_op = 'UPDATE' then
   if new.thread_id is distinct from old.thread_id
      or new.from_address is distinct from old.from_address
      or new.to_addresses is distinct from old.to_addresses
      or new.cc_addresses is distinct from old.cc_addresses
      or new.bcc_addresses is distinct from old.bcc_addresses then
     perform public.rebuild_thread_people(old.thread_id);
     if new.thread_id is distinct from old.thread_id then
       perform public.rebuild_thread_people(new.thread_id);
     end if;
   end if;
   return new;
 end if;
 perform public.rebuild_thread_people(old.thread_id);
 return old;
end $$;
drop trigger if exists track_thread_people on public.email_messages;
create trigger track_thread_people after insert or update or delete on public.email_messages
for each row execute function public.track_thread_people();

-- Everything already in the CRM.
insert into public.email_thread_people (thread_id, address)
select distinct m.thread_id, a
from public.email_messages m,
     public.message_addresses(m.from_address, m.to_addresses, m.cc_addresses,
                              m.bcc_addresses) a
on conflict do nothing;

-- ── 2. Your addresses: your own, and accounts linked to yours ────────────────
create or replace function public.my_addresses() returns text[]
language sql stable security definer set search_path = '' as $$
 select coalesce(array_agg(distinct e), '{}') from (
   select lower(p.email) as e from public.profiles p
   where p.id = auth.uid() and p.email is not null
   union all
   select l.linked_email from public.account_links l
   join public.profiles p on p.email = l.main_email
   where p.id = auth.uid()
 ) s;
$$;
revoke all on function public.my_addresses() from public, anon;
grant execute on function public.my_addresses() to authenticated;

-- ── 3. Who can read a conversation ───────────────────────────────────────────
-- Same as 0012, plus: conversations you're on.
create or replace function public.can_read_thread(p_thread uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select public.current_role() is not null and (
   exists (select 1 from public.email_threads t
           where t.id = p_thread
             and (t.project_id is not null or t.client_id is not null
                  or t.assigned_to = auth.uid()))
   or exists (select 1 from public.email_thread_sources s
              where s.thread_id = p_thread and public.can_read_mailbox(s.mailbox_id))
   or exists (select 1 from public.email_thread_people w
              where w.thread_id = p_thread and w.address = any(public.my_addresses()))
 );
$$;

-- The newest conversations you're on, for the Inbox's "Emails I'm on" folder.
create or replace function public.my_email_threads(p_limit int default 300)
returns setof uuid language sql stable security definer set search_path = '' as $$
 select t.id from public.email_threads t
 where public.current_role() is not null
   and t.id in (select w.thread_id from public.email_thread_people w
                where w.address = any(public.my_addresses()))
 order by t.last_message_at desc
 limit greatest(1, least(coalesce(p_limit, 300), 1000));
$$;
revoke all on function public.my_email_threads(int) from public, anon;
grant execute on function public.my_email_threads(int) to authenticated;

-- Whether you're on one conversation.
create or replace function public.am_on_thread(p_thread uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists (select 1 from public.email_thread_people w
                where w.thread_id = p_thread and w.address = any(public.my_addresses()));
$$;
revoke all on function public.am_on_thread(uuid) from public, anon;
grant execute on function public.am_on_thread(uuid) to authenticated;
