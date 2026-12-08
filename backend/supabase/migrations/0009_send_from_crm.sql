-- Dabaran CRM · sending from the CRM.
-- Run in the Supabase SQL Editor after 0008_own_mail_only.sql. Safe to run more than once.
--
-- Emails sent from the CRM go out through Gmail (as the person, or as a shared address) and are
-- then copied back in like any other email. This update makes a reply join the conversation it
-- answers even when the original arrived in a different mailbox: besides Gmail's own thread and
-- the Message-ID, an email is also matched by the In-Reply-To / References headers.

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
 -- A reply that points at an email the CRM already has (In-Reply-To / References) joins its
 -- conversation, even when it was sent from a mailbox that doesn't hold the original.
 if v_thread is null then
   select em.thread_id into v_thread from public.email_messages em
   where em.internet_message_id in (
     select x->>'in_reply_to' from jsonb_array_elements(p_messages) x
     union
     select jsonb_array_elements_text(coalesce(x->'references', '[]'))
     from jsonb_array_elements(p_messages) x)
   order by em.sent_at desc limit 1;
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

revoke all on function public.ingest_gmail_thread(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_gmail_thread(uuid, text, jsonb) to service_role;
