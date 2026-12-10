-- Dabaran CRM · AI analysis of client emails (Claude), kept so it isn't paid for twice.
-- Run in the Supabase SQL Editor after 0010_mail_folders.sql. Safe to run more than once.
--
-- Someone clicks "Analyse" on a conversation; the server asks Claude to read it and suggest
-- the client, contact, project, budget, dates and tasks. Suggestions only: nothing is created
-- until a person clicks. Each analysis records how many messages the conversation had, so the
-- app can say when newer mail has arrived. Readable by anyone who can read the conversation;
-- written only by the server.

create table if not exists public.email_analyses (
 id uuid primary key default gen_random_uuid(),
 thread_id uuid not null references public.email_threads(id) on delete cascade,
 message_count integer not null,
 result jsonb not null,
 model text not null,
 input_tokens integer,
 output_tokens integer,
 created_by uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default now()
);
create index if not exists email_analyses_thread_idx
 on public.email_analyses (thread_id, created_at desc);

alter table public.email_analyses enable row level security;
grant select on public.email_analyses to authenticated;
drop policy if exists email_analyses_read on public.email_analyses;
create policy email_analyses_read on public.email_analyses for select to authenticated
 using (public.can_read_thread(thread_id));
