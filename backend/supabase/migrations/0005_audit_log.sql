-- Dabaran CRM · audit log (Figma A11).
-- Run in the Supabase SQL Editor after 0004_google_workspace_staff.sql. Safe to run more than once.
--
-- Database triggers record sensitive changes as they happen, whichever path made them (the app,
-- the Google directory sync, or the SQL Editor), so the log can't be skipped. Names are copied
-- into each entry so it still reads correctly after people or projects are renamed.
-- Only Admins can read it. Nobody can edit or delete entries from the app.
--
-- The action names match AuditAction in shared/src/domain.ts.

create table if not exists public.audit_log (
 id uuid primary key default gen_random_uuid(),
 created_at timestamptz not null default now(),
 action text not null check (action in ('role_changed','department_changed','access_removed',
   'access_restored','pm_assigned','pm_reassigned','project_created','payment_recorded')),
 -- null = a system change (directory sync, SQL Editor).
 actor_id uuid references public.profiles(id) on delete set null,
 actor_name text not null,
 target text not null,
 detail text not null default ''
);
create index if not exists audit_log_created_idx on public.audit_log (created_at desc);

alter table public.audit_log enable row level security;
grant select on public.audit_log to authenticated;
drop policy if exists audit_log_admin_read on public.audit_log;
create policy audit_log_admin_read on public.audit_log for select to authenticated
 using (public.current_role() = 'admin');

-- ── Helpers ──────────────────────────────────────────────────────────────────
create or replace function public.role_label(p_role public.app_role) returns text
language sql immutable set search_path = '' as $$
 select case p_role
   when 'admin' then 'Admin'
   when 'senior_pm' then 'Senior PM'
   when 'pm' then 'Project Manager'
   when 'production' then 'Production'
   else 'No CRM role' end;
$$;

create or replace function public.write_audit(p_action text, p_target text, p_detail text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid();
begin
 insert into public.audit_log (action, actor_id, actor_name, target, detail)
 values (
   p_action,
   v_actor,
   coalesce((select nullif(display_name, '') from public.profiles where id = v_actor),
            'Google Workspace sync / system'),
   coalesce(p_target, ''),
   coalesce(p_detail, '')
 );
end $$;
-- Only the triggers below call it.
revoke all on function public.write_audit(text, text, text) from public, anon, authenticated;

create or replace function public.project_label(p_project_id uuid) returns text
language sql stable security definer set search_path = '' as $$
 select coalesce(nullif(c.brand_name, ''), c.legal_name) || ' · ' || p.name
 from public.projects p join public.clients c on c.id = p.client_id
 where p.id = p_project_id;
$$;

create or replace function public.profile_name(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
 select coalesce(nullif(display_name, ''), email, 'Unknown') from public.profiles where id = p_id;
$$;

-- ── Staff changes ────────────────────────────────────────────────────────────
create or replace function public.audit_profile_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_who text := coalesce(nullif(new.display_name, ''), new.email, 'Unknown');
begin
 if new.role is distinct from old.role then
   perform public.write_audit('role_changed', v_who,
     public.role_label(old.role) || ' → ' || public.role_label(new.role));
 end if;
 if new.department is distinct from old.department then
   perform public.write_audit('department_changed', v_who,
     coalesce(old.department, 'Not set') || ' → ' || coalesce(new.department, 'Not set'));
 end if;
 if new.is_active is distinct from old.is_active then
   perform public.write_audit(
     case when new.is_active then 'access_restored' else 'access_removed' end, v_who, '');
 end if;
 return new;
end $$;
drop trigger if exists audit_profile_change on public.profiles;
create trigger audit_profile_change after update on public.profiles
for each row execute function public.audit_profile_change();

-- ── Projects ─────────────────────────────────────────────────────────────────
create or replace function public.audit_project_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 perform public.write_audit('project_created', public.project_label(new.id),
   case when new.pm_id is null then 'No PM yet' else 'PM: ' || public.profile_name(new.pm_id) end);
 return new;
end $$;
drop trigger if exists audit_project_insert on public.projects;
create trigger audit_project_insert after insert on public.projects
for each row execute function public.audit_project_insert();

create or replace function public.audit_project_pm_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.pm_id is distinct from old.pm_id and new.pm_id is not null then
   perform public.write_audit(
     case when old.pm_id is null then 'pm_assigned' else 'pm_reassigned' end,
     public.project_label(new.id),
     case when old.pm_id is null then public.profile_name(new.pm_id)
          else public.profile_name(old.pm_id) || ' → ' || public.profile_name(new.pm_id) end);
 end if;
 return new;
end $$;
drop trigger if exists audit_project_pm_change on public.projects;
create trigger audit_project_pm_change after update of pm_id on public.projects
for each row execute function public.audit_project_pm_change();

-- ── Payments ─────────────────────────────────────────────────────────────────
create or replace function public.audit_payment_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 perform public.write_audit('payment_recorded',
   coalesce(public.project_label(new.project_id),
            (select coalesce(nullif(brand_name, ''), legal_name) from public.clients
             where id = new.client_id)),
   new.currency || ' ' || to_char(new.amount, 'FM999,999,999,990.00') || ' · ' ||
   case new.billing when 'recurring' then 'Recurring' else 'One-time' end);
 return new;
end $$;
drop trigger if exists audit_payment_insert on public.payments;
create trigger audit_payment_insert after insert on public.payments
for each row execute function public.audit_payment_insert();
