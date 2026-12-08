-- Dabaran CRM · Gmail sync into the shared inbox.
-- Run in the Supabase SQL Editor after 0006_email.sql. Safe to run more than once.
--
-- The sync (server-side, Supabase secret key) copies each mailbox's conversations in two phases:
--   1. a first import of the last year, resumable page by page (import_page_token);
--   2. after that, only what changed, using Gmail's history id.
-- Email bodies are NOT stored at import, to keep the database small. They're fetched from Gmail
-- the first time someone opens the conversation, then kept (body_loaded).
--
-- Mailboxes: every person in a CRM Google group gets their personal mailbox connected
-- (ensure_staff_mailboxes); Admins add shared addresses such as projects@ by hand.
--
-- All functions here are for the server only: nobody signed in to the app can run them.

-- ── 1. Sync progress ─────────────────────────────────────────────────────────
alter table public.mailboxes
 add column if not exists import_page_token text,
 add column if not exists import_started_at timestamptz,
 add column if not exists import_done_at timestamptz,
 add column if not exists imported_threads integer not null default 0;

alter table public.email_messages
 add column if not exists body_loaded boolean not null default false;

-- ── 2. Personal mailboxes follow the CRM groups ──────────────────────────────
-- Everyone in a CRM group (and not suspended) on the domain gets their mailbox connected;
-- people who leave every group get theirs disconnected (their synced mail stays).
create or replace function public.ensure_staff_mailboxes(p_domain text)
returns void language plpgsql security definer set search_path = '' as $$
begin
 insert into public.mailboxes (provider, address, display_name, kind, owner_id, connection_status)
 select 'google', d.email, d.full_name, 'personal', p.id, 'connected'
 from public.staff_directory d
 left join public.profiles p on p.email = d.email
 where d.email like '%@' || lower(p_domain) and d.crm_role is not null and not d.suspended
 on conflict (provider, address) do update
   set display_name = excluded.display_name,
       owner_id = coalesce(excluded.owner_id, public.mailboxes.owner_id),
       connection_status = case when public.mailboxes.connection_status = 'disconnected'
                                then 'connected' else public.mailboxes.connection_status end;

 update public.mailboxes m set connection_status = 'disconnected'
 where m.kind = 'personal' and m.address like '%@' || lower(p_domain)
   and m.connection_status <> 'disconnected'
   and not exists (select 1 from public.staff_directory d
                   where d.email = m.address and d.crm_role is not null and not d.suspended);
end $$;

-- ── 3. Keep a conversation's summary in step with its messages ───────────────
create or replace function public.refresh_email_thread(p_thread uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not exists (select 1 from public.email_messages where thread_id = p_thread) then
   delete from public.email_threads where id = p_thread;
   return;
 end if;
 update public.email_threads t set
   subject = f.subject,
   snippet = l.snippet,
   from_name = l.from_name,
   from_address = l.from_address,
   last_message_at = l.sent_at,
   message_count = (select count(*) from public.email_messages where thread_id = p_thread),
   has_attachments = exists (select 1 from public.email_attachments a
                             join public.email_messages m on m.id = a.message_id
                             where m.thread_id = p_thread and not a.is_inline),
   participants = coalesce((
     select jsonb_agg(x.a order by x.a->>'email')
     from (select distinct on (lower(a->>'email')) a
           from public.email_messages m,
                jsonb_array_elements(jsonb_build_array(jsonb_build_object('name', m.from_name,
                  'email', m.from_address)) || m.to_addresses || m.cc_addresses) a
           where m.thread_id = p_thread and coalesce(a->>'email', '') <> ''
           order by lower(a->>'email')) x), '[]')
 from (select subject from public.email_messages where thread_id = p_thread
       order by sent_at asc limit 1) f,
      (select snippet, from_name, from_address, sent_at from public.email_messages
       where thread_id = p_thread order by sent_at desc limit 1) l
 where t.id = p_thread;
end $$;

-- ── 4. One Gmail conversation from one mailbox → the CRM ─────────────────────
-- p_messages: [{ gmail_id, internet_message_id, in_reply_to, references[], from_name,
--   from_address, to[], cc[], bcc[], reply_to[], subject, sent_at, snippet, label_ids[],
--   is_unread, direction, attachments: [{ filename, mime_type, size_bytes, content_id,
--   is_inline, part_id }] }]
-- The same email already copied from another mailbox (same Message-ID) is reused, so a
-- conversation shared by several people appears once.
create or replace function public.ingest_gmail_thread(
 p_mailbox uuid, p_gmail_thread_id text, p_messages jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
 v_thread uuid;
 v_msg uuid;
 m jsonb;
begin
 select thread_id into v_thread from public.email_thread_sources
 where mailbox_id = p_mailbox and gmail_thread_id = p_gmail_thread_id;

 if v_thread is null then
   select em.thread_id into v_thread from public.email_messages em
   where em.internet_message_id in
         (select x->>'internet_message_id' from jsonb_array_elements(p_messages) x)
   order by em.sent_at limit 1;
 end if;
 if v_thread is null then
   insert into public.email_threads default values returning id into v_thread;
 end if;

 insert into public.email_thread_sources (thread_id, mailbox_id, gmail_thread_id)
 values (v_thread, p_mailbox, p_gmail_thread_id)
 on conflict (mailbox_id, gmail_thread_id) do nothing;

 for m in select * from jsonb_array_elements(p_messages) loop
   insert into public.email_messages (thread_id, internet_message_id, in_reply_to, references_ids,
     from_name, from_address, to_addresses, cc_addresses, bcc_addresses, reply_to, subject,
     sent_at, snippet, direction)
   values (v_thread, m->>'internet_message_id', nullif(m->>'in_reply_to', ''),
     coalesce(array(select jsonb_array_elements_text(m->'references')), '{}'),
     coalesce(m->>'from_name', ''), coalesce(m->>'from_address', ''),
     coalesce(m->'to', '[]'), coalesce(m->'cc', '[]'), coalesce(m->'bcc', '[]'),
     coalesce(m->'reply_to', '[]'), coalesce(m->>'subject', ''),
     (m->>'sent_at')::timestamptz, coalesce(m->>'snippet', ''), m->>'direction')
   on conflict (internet_message_id) do update
     set snippet = case when public.email_messages.snippet = '' then excluded.snippet
                        else public.email_messages.snippet end
   returning id into v_msg;

   if not exists (select 1 from public.email_attachments where message_id = v_msg) then
     insert into public.email_attachments (message_id, filename, mime_type, size_bytes, content_id,
       is_inline, mailbox_id, gmail_message_id, gmail_part_id)
     select v_msg, coalesce(a->>'filename', ''), coalesce(a->>'mime_type', 'application/octet-stream'),
       coalesce((a->>'size_bytes')::bigint, 0), nullif(a->>'content_id', ''),
       coalesce((a->>'is_inline')::boolean, false), p_mailbox, m->>'gmail_id', a->>'part_id'
     from jsonb_array_elements(coalesce(m->'attachments', '[]')) a;
   end if;

   insert into public.email_message_sources (message_id, mailbox_id, gmail_message_id, label_ids,
     is_unread)
   values (v_msg, p_mailbox, m->>'gmail_id',
     coalesce(array(select jsonb_array_elements_text(m->'label_ids')), '{}'),
     coalesce((m->>'is_unread')::boolean, false))
   on conflict (mailbox_id, gmail_message_id) do update
     set label_ids = excluded.label_ids,
         -- A "read" made in the CRM that Gmail hasn't heard about yet wins.
         is_unread = case when public.email_message_sources.needs_gmail_update then false
                          else excluded.is_unread end;
 end loop;

 perform public.refresh_email_thread(v_thread);
 return v_thread;
end $$;

-- ── 5. Messages deleted in a mailbox ─────────────────────────────────────────
-- Removes that mailbox's copies. An email disappears from the CRM only when no connected
-- mailbox still has it.
create or replace function public.remove_gmail_messages(p_mailbox uuid, p_gmail_ids text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
 v_threads uuid[];
 t uuid;
begin
 select coalesce(array_agg(distinct m.thread_id), '{}') into v_threads
 from public.email_message_sources s join public.email_messages m on m.id = s.message_id
 where s.mailbox_id = p_mailbox and s.gmail_message_id = any(p_gmail_ids);

 delete from public.email_message_sources
 where mailbox_id = p_mailbox and gmail_message_id = any(p_gmail_ids);

 delete from public.email_messages m
 where m.thread_id = any(v_threads)
   and not exists (select 1 from public.email_message_sources s where s.message_id = m.id);

 -- The mailbox no longer holds anything in these conversations.
 delete from public.email_thread_sources ts
 where ts.mailbox_id = p_mailbox and ts.thread_id = any(v_threads)
   and not exists (select 1 from public.email_message_sources s
                   join public.email_messages m on m.id = s.message_id
                   where m.thread_id = ts.thread_id and s.mailbox_id = p_mailbox);

 foreach t in array v_threads loop
   perform public.refresh_email_thread(t);
 end loop;
end $$;

-- ── 6. Bodies, fetched when a conversation is first opened ──────────────────
-- p_bodies: [{ message_id, body_html, body_text }]
create or replace function public.store_email_bodies(p_bodies jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
 update public.email_messages m
    set body_html = coalesce(b->>'body_html', ''),
        body_text = coalesce(b->>'body_text', ''),
        body_loaded = true
   from jsonb_array_elements(p_bodies) b
  where m.id = (b->>'message_id')::uuid;
end $$;

-- ── 7. Reading marks mail read only in your own mailboxes ────────────────────
-- Admins can see every mailbox, but opening a colleague's conversation must not mark it read
-- in the colleague's Gmail. Only mailboxes you own or were given access to count.
create or replace function public.mark_email_thread_read(p_thread uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not public.can_read_thread(p_thread) then
   raise exception 'Conversation not found';
 end if;
 update public.email_message_sources ms
    set is_unread = false, needs_gmail_update = true
   from public.email_messages m
  where m.id = ms.message_id and m.thread_id = p_thread and ms.is_unread
    and (exists (select 1 from public.mailboxes b where b.id = ms.mailbox_id and b.owner_id = auth.uid())
         or exists (select 1 from public.mailbox_permissions p
                    where p.mailbox_id = ms.mailbox_id and p.member_id = auth.uid() and p.can_read));
end $$;
revoke all on function public.mark_email_thread_read(uuid) from public, anon;
grant execute on function public.mark_email_thread_read(uuid) to authenticated;

-- "Unread" in the conversation list means unread in YOUR mailboxes (same rule as above).
create or replace view public.email_thread_list with (security_invoker = true) as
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
                             and p.can_read))) as is_unread
from public.email_threads t;
grant select on public.email_thread_list to authenticated;

-- ── 8. Server only ───────────────────────────────────────────────────────────
revoke all on function public.ensure_staff_mailboxes(text) from public, anon, authenticated;
revoke all on function public.refresh_email_thread(uuid) from public, anon, authenticated;
revoke all on function public.ingest_gmail_thread(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.remove_gmail_messages(uuid, text[]) from public, anon, authenticated;
revoke all on function public.store_email_bodies(jsonb) from public, anon, authenticated;
grant execute on function public.ensure_staff_mailboxes(text) to service_role;
grant execute on function public.refresh_email_thread(uuid) to service_role;
grant execute on function public.ingest_gmail_thread(uuid, text, jsonb) to service_role;
grant execute on function public.remove_gmail_messages(uuid, text[]) to service_role;
grant execute on function public.store_email_bodies(jsonb) to service_role;
