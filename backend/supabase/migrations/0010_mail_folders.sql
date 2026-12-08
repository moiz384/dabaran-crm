-- Dabaran CRM · mail folders (Inbox, Starred, Sent, Spam, Trash, All mail).
-- Run in the Supabase SQL Editor after 0009_send_from_crm.sql. Safe to run more than once
-- (but each run queues the mailboxes for another re-import).
--
-- Folders come from Gmail's own labels on YOUR copies of a conversation (INBOX, SENT, SPAM,
-- TRASH, STARRED…), so everything sits where Gmail has it: something you sent shows under
-- Sent, and in the Inbox only once a reply arrives.
--
-- Spam and Trash weren't imported before; every mailbox is re-imported once in the background
-- to bring them in (existing mail is simply re-confirmed, nothing is duplicated).

-- The conversation list, now with the viewer's labels (only from mailboxes they own or were
-- given access to; a colleague's labels never show).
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
                               and p.can_read))), '{}') as my_labels
from public.email_threads t;
grant select on public.email_thread_list to authenticated;

-- Re-import every connected mailbox once, now including Spam and Trash.
update public.mailboxes
   set import_started_at = null, import_done_at = null, import_page_token = null,
       imported_threads = 0
 where connection_status <> 'disconnected';
