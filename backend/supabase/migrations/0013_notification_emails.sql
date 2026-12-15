-- Dabaran CRM · email alerts for notifications.
-- Run in the Supabase SQL Editor after 0012_email_triage.sql. Safe to run more than once.
--
-- Every few minutes a server job (Vercel cron) puts one email into each person's own Gmail
-- inbox listing their new notifications that are still unread in the CRM. Nothing is sent:
-- the alert is placed directly in their mailbox through the existing Google connection.
--
-- notifications.emailed_at  when the alert went out (or was skipped); null = not handled yet
-- profiles.email_alerts      each person's on/off switch (Settings), on by default

do $$
begin
 if not exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'notifications'
                  and column_name = 'emailed_at') then
   alter table public.notifications add column emailed_at timestamptz;
   -- Notifications from before this change are never emailed.
   update public.notifications set emailed_at = now();
 end if;
end $$;

create index if not exists notifications_to_email_idx on public.notifications (created_at)
 where emailed_at is null and read_at is null and resolved_at is null;

alter table public.profiles
 add column if not exists email_alerts boolean not null default true;

-- Your own switch.
create or replace function public.set_my_email_alerts(p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null then raise exception 'Sign in is required'; end if;
 update public.profiles set email_alerts = coalesce(p_on, true) where id = auth.uid();
end $$;
revoke all on function public.set_my_email_alerts(boolean) from public, anon;
grant execute on function public.set_my_email_alerts(boolean) to authenticated;
