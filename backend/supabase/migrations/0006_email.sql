-- Dabaran CRM · email for the shared inbox (Figma W24–W26).
-- Run in the Supabase SQL Editor after 0005_audit_log.sql. Safe to run more than once.
--
-- Mail is copied in from the company's Google Workspace mailboxes by the Gmail sync, a server
-- job that uses the service role (built when the Google connection is set up). The app never
-- writes mail rows directly. It can only link a conversation to a project and mark it read,
-- through the functions at the end of this file.
--
-- One conversation = one email_threads row, even when the same emails sit in several
-- mailboxes (a client wrote to two people, or someone was CC'd). email_thread_sources and
-- email_message_sources record which mailbox holds which Gmail copy. Messages are matched
-- across mailboxes by their Message-ID header.
--
-- Who can read a conversation (same rule as canReadThread in shared/src/mail.ts):
--   linked to a project or client → every active staff member (everyone sees every project)
--   not linked yet                → Admins, and people allowed to read one of its mailboxes
-- A mailbox can be read by its owner, by Admins, and by anyone given can_read on it in
-- mailbox_permissions. Sending needs ownership or can_send.

-- ── 1. Mailboxes ─────────────────────────────────────────────────────────────
-- 0001 created a placeholder mailboxes table for Google and Zoho. Zoho is no longer used.
delete from public.mailboxes where provider <> 'google';
alter table public.mailboxes drop constraint if exists mailboxes_provider_check;
alter table public.mailboxes add constraint mailboxes_provider_check check (provider = 'google');

alter table public.mailboxes
 add column if not exists display_name text not null default '',
 add column if not exists kind text not null default 'personal',
 -- The person whose Gmail this is; null for shared addresses such as projects@.
 add column if not exists owner_id uuid references public.profiles(id) on delete set null,
 -- Gmail sync bookmarks: the history id to continue from, and when the push watch expires.
 add column if not exists gmail_history_id text,
 add column if not exists watch_expires_at timestamptz,
 add column if not exists last_synced_at timestamptz,
 add column if not exists sync_error text,
 add column if not exists created_at timestamptz not null default now();

alter table public.mailboxes drop constraint if exists mailboxes_kind_check;
alter table public.mailboxes add constraint mailboxes_kind_check
 check (kind in ('personal', 'shared'));
alter table public.mailboxes drop constraint if exists mailboxes_status_check;
alter table public.mailboxes add constraint mailboxes_status_check
 check (connection_status in ('disconnected', 'connected', 'error'));
alter table public.mailboxes drop constraint if exists mailboxes_address_lower;
alter table public.mailboxes add constraint mailboxes_address_lower
 check (address = lower(address));

-- ── 2. Conversations, messages, attachments ─────────────────────────────────
create table if not exists public.email_threads (
 id uuid primary key default gen_random_uuid(),
 subject text not null default '',
 -- Copied from the latest message so the conversation list loads without the bodies.
 snippet text not null default '',
 from_name text not null default '',
 from_address text not null default '',
 participants jsonb not null default '[]', -- [{ "name": "...", "email": "..." }]
 last_message_at timestamptz not null default now(),
 message_count integer not null default 0,
 has_attachments boolean not null default false,
 project_id uuid references public.projects(id) on delete set null,
 client_id uuid references public.clients(id) on delete set null,
 -- auto = matched by the sync; manual = someone chose the project in the CRM.
 link_source text check (link_source in ('auto', 'manual')),
 linked_by uuid references public.profiles(id) on delete set null,
 linked_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists email_threads_latest_idx on public.email_threads (last_message_at desc);
create index if not exists email_threads_project_idx on public.email_threads (project_id);
create index if not exists email_threads_client_idx on public.email_threads (client_id);

-- Which Gmail thread in which mailbox belongs to each conversation.
create table if not exists public.email_thread_sources (
 thread_id uuid not null references public.email_threads(id) on delete cascade,
 mailbox_id uuid not null references public.mailboxes(id) on delete cascade,
 gmail_thread_id text not null,
 primary key (mailbox_id, gmail_thread_id)
);
create index if not exists email_thread_sources_thread_idx on public.email_thread_sources (thread_id);

create table if not exists public.email_messages (
 id uuid primary key default gen_random_uuid(),
 thread_id uuid not null references public.email_threads(id) on delete cascade,
 -- The Message-ID header. Replies point at it (In-Reply-To / References), which keeps
 -- conversations together in Gmail and in the client's email app.
 internet_message_id text not null unique,
 in_reply_to text,
 references_ids text[] not null default '{}',
 from_name text not null default '',
 from_address text not null,
 to_addresses jsonb not null default '[]',
 cc_addresses jsonb not null default '[]',
 bcc_addresses jsonb not null default '[]', -- only known for mail sent by the company
 reply_to jsonb not null default '[]',
 subject text not null default '',
 sent_at timestamptz not null,
 snippet text not null default '',
 -- The original HTML as received. The API removes anything unsafe before showing it.
 body_html text not null default '',
 body_text text not null default '',
 direction text not null check (direction in ('inbound', 'outbound')),
 -- The staff member who sent it from the CRM, if they did.
 sent_by uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default now()
);
create index if not exists email_messages_thread_idx on public.email_messages (thread_id, sent_at);

-- Each mailbox's Gmail copy of a message, with its labels and read state.
create table if not exists public.email_message_sources (
 message_id uuid not null references public.email_messages(id) on delete cascade,
 mailbox_id uuid not null references public.mailboxes(id) on delete cascade,
 gmail_message_id text not null,
 label_ids text[] not null default '{}',
 is_unread boolean not null default false,
 -- Set when someone reads it in the CRM; the sync then marks it read in Gmail too.
 needs_gmail_update boolean not null default false,
 primary key (mailbox_id, gmail_message_id)
);
create index if not exists email_message_sources_message_idx
 on public.email_message_sources (message_id);

-- File details only. The bytes are fetched from Gmail when someone opens the file.
create table if not exists public.email_attachments (
 id uuid primary key default gen_random_uuid(),
 message_id uuid not null references public.email_messages(id) on delete cascade,
 filename text not null default '',
 mime_type text not null default 'application/octet-stream',
 size_bytes bigint not null default 0,
 content_id text, -- inline images are referenced from the HTML as cid:<content_id>
 is_inline boolean not null default false,
 mailbox_id uuid references public.mailboxes(id) on delete set null,
 gmail_message_id text,
 gmail_part_id text
);
create index if not exists email_attachments_message_idx on public.email_attachments (message_id);

-- ── 3. Who can read and send ─────────────────────────────────────────────────
create or replace function public.can_read_mailbox(p_mailbox uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select public.current_role() is not null and (
   public.current_role() = 'admin'
   or exists (select 1 from public.mailboxes m where m.id = p_mailbox and m.owner_id = auth.uid())
   or exists (select 1 from public.mailbox_permissions p
              where p.mailbox_id = p_mailbox and p.member_id = auth.uid() and p.can_read)
 );
$$;

create or replace function public.can_send_mailbox(p_mailbox uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select public.current_role() is not null and (
   exists (select 1 from public.mailboxes m where m.id = p_mailbox and m.owner_id = auth.uid())
   or exists (select 1 from public.mailbox_permissions p
              where p.mailbox_id = p_mailbox and p.member_id = auth.uid() and p.can_send)
 );
$$;

create or replace function public.can_read_thread(p_thread uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select public.current_role() is not null and (
   exists (select 1 from public.email_threads t
           where t.id = p_thread and (t.project_id is not null or t.client_id is not null))
   or public.current_role() = 'admin'
   or exists (select 1 from public.email_thread_sources s
              where s.thread_id = p_thread and public.can_read_mailbox(s.mailbox_id))
 );
$$;

create or replace function public.can_read_message(p_message uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select public.can_read_thread((select m.thread_id from public.email_messages m where m.id = p_message));
$$;

-- ── 4. Row Level Security: read-only for the app ────────────────────────────
alter table public.email_threads enable row level security;
alter table public.email_thread_sources enable row level security;
alter table public.email_messages enable row level security;
alter table public.email_message_sources enable row level security;
alter table public.email_attachments enable row level security;

grant select on public.mailboxes, public.email_threads, public.email_thread_sources,
 public.email_messages, public.email_message_sources, public.email_attachments to authenticated;

-- Every staff member may see which mailboxes are connected (addresses only, no mail).
drop policy if exists mailboxes_read on public.mailboxes;
create policy mailboxes_read on public.mailboxes for select to authenticated
 using (public.current_role() is not null);

drop policy if exists email_threads_read on public.email_threads;
create policy email_threads_read on public.email_threads for select to authenticated
 using (public.can_read_thread(id));
drop policy if exists email_thread_sources_read on public.email_thread_sources;
create policy email_thread_sources_read on public.email_thread_sources for select to authenticated
 using (public.can_read_thread(thread_id));
drop policy if exists email_messages_read on public.email_messages;
create policy email_messages_read on public.email_messages for select to authenticated
 using (public.can_read_thread(thread_id));
drop policy if exists email_message_sources_read on public.email_message_sources;
create policy email_message_sources_read on public.email_message_sources for select to authenticated
 using (public.can_read_message(message_id));
drop policy if exists email_attachments_read on public.email_attachments;
create policy email_attachments_read on public.email_attachments for select to authenticated
 using (public.can_read_message(message_id));

-- The conversation list: each thread with its mailboxes and whether anything is unread.
-- security_invoker = the policies above still decide which rows each person gets.
create or replace view public.email_thread_list with (security_invoker = true) as
select t.*,
 coalesce((select array_agg(distinct s.mailbox_id) from public.email_thread_sources s
           where s.thread_id = t.id), '{}') as mailbox_ids,
 exists (select 1 from public.email_messages m
         join public.email_message_sources ms on ms.message_id = m.id
         where m.thread_id = t.id and ms.is_unread) as is_unread
from public.email_threads t;
grant select on public.email_thread_list to authenticated;

-- The mailboxes, with what the signed-in member may do with each.
create or replace function public.my_mailboxes()
returns table (id uuid, address text, display_name text, kind text, connection_status text,
               last_synced_at timestamptz, can_read boolean, can_send boolean,
               can_email_clients boolean)
language sql stable security definer set search_path = '' as $$
 select m.id, m.address, m.display_name, m.kind, m.connection_status, m.last_synced_at,
   public.can_read_mailbox(m.id), public.can_send_mailbox(m.id),
   coalesce((select w.can_email_clients from public.workspace_domains w
             where w.domain = split_part(m.address, '@', 2)), false)
 from public.mailboxes m
 where public.current_role() is not null
 order by m.address;
$$;
revoke all on function public.my_mailboxes() from public, anon;
grant execute on function public.my_mailboxes() to authenticated;

-- ── 5. What the app may change ───────────────────────────────────────────────
-- Link a conversation to a project (its client comes along), or unlink it with null.
-- Anyone who can read the conversation may do this. Linking makes it visible to all staff.
create or replace function public.link_email_thread(p_thread uuid, p_project uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_client uuid;
begin
 if not public.can_read_thread(p_thread) then
   raise exception 'Conversation not found';
 end if;
 if p_project is null then
   update public.email_threads
      set project_id = null, client_id = null, link_source = null, linked_by = null, linked_at = null
    where id = p_thread;
   return;
 end if;
 select client_id into v_client from public.projects where id = p_project;
 if not found then
   raise exception 'Project not found';
 end if;
 update public.email_threads
    set project_id = p_project, client_id = v_client, link_source = 'manual',
        linked_by = auth.uid(), linked_at = now()
  where id = p_thread;
end $$;
revoke all on function public.link_email_thread(uuid, uuid) from public, anon;
grant execute on function public.link_email_thread(uuid, uuid) to authenticated;

-- Mark a conversation read in the mailboxes this person can read.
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
    and public.can_read_mailbox(ms.mailbox_id);
end $$;
revoke all on function public.mark_email_thread_read(uuid) from public, anon;
grant execute on function public.mark_email_thread_read(uuid) to authenticated;
