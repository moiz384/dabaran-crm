-- Dabaran CRM · staff come from Google Workspace.
-- Run in the Supabase SQL Editor after 0003_staff_departments.sql. Safe to run more than once.
--
-- Staff accounts live in two separate Google Workspaces:
--   dabaran.com       client-facing staff (may email clients)
--   kinetic-flow.com  internal staff
--
-- This migration:
--   1. allows sign-in only from those two domains (new accounts from any other domain are
--      refused, and existing ones lose access);
--   2. adds staff_directory, the CRM's copy of the Google Workspace directory. The directory
--      sync (server-side, coming later) is the only writer;
--   3. copies each person's role, job title and department from the directory onto their
--      profile, at first sign-in and whenever the directory changes. People the directory
--      manages can't be edited from the app; Admins change them in Google Admin instead.
--
-- Until the sync is running, staff_directory is empty and everything works as before:
-- new people start as Production and Admins set roles in Settings → Staff.

-- ── 1. Company domains ───────────────────────────────────────────────────────
create table if not exists public.workspace_domains (
 domain text primary key check (domain = lower(domain)),
 label text not null,
 can_email_clients boolean not null default false
);
insert into public.workspace_domains (domain, label, can_email_clients) values
 ('dabaran.com', 'Dabaran', true),
 ('kinetic-flow.com', 'Kinetic Flow', false)
on conflict (domain) do update
 set label = excluded.label, can_email_clients = excluded.can_email_clients;

alter table public.workspace_domains enable row level security;
grant select on public.workspace_domains to authenticated;
drop policy if exists workspace_domains_read on public.workspace_domains;
create policy workspace_domains_read on public.workspace_domains for select to authenticated
 using (true);

create or replace function public.is_company_email(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists (
   select 1 from public.workspace_domains
   where domain = lower(split_part(coalesce(p_email, ''), '@', 2))
 );
$$;

-- ── 2. Google Workspace directory ────────────────────────────────────────────
-- One row per Google account, keyed by email. Written only with server credentials.
create table if not exists public.staff_directory (
 email text primary key check (email = lower(email) and public.is_company_email(email)),
 google_user_id text unique,
 full_name text not null default '',
 job_title text,
 -- Free text in Google Admin; mapped onto the CRM's department list by match_staff_department.
 department text,
 -- Links one person's dabaran.com and kinetic-flow.com accounts (same ID in both Workspaces).
 employee_id text,
 -- From the person's CRM Google Group. null = in no CRM group = no CRM access.
 crm_role public.app_role,
 suspended boolean not null default false,
 synced_at timestamptz not null default now()
);
alter table public.staff_directory enable row level security;
grant select on public.staff_directory to authenticated;
drop policy if exists staff_directory_admin_read on public.staff_directory;
create policy staff_directory_admin_read on public.staff_directory for select to authenticated
 using (public.current_role() = 'admin');

-- Google's department text → one of the CRM's departments (case-insensitive), else 'Other'.
create or replace function public.match_staff_department(p_department text) returns text
language sql immutable set search_path = '' as $$
 select case
   when nullif(trim(p_department), '') is null then null
   else coalesce(
     (select d from unnest(array['Management','PPC','Email Marketing','UI/UX Design',
                                 'Development','SEO','Content','Video / Motion Design','Other']) d
      where lower(d) = lower(trim(p_department))),
     'Other')
 end;
$$;

-- ── 3. Profile fields ────────────────────────────────────────────────────────
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists job_title text;
alter table public.profiles add column if not exists employee_id text;
alter table public.profiles add column if not exists managed_by_google boolean not null default false;
create index if not exists profiles_email_idx on public.profiles (email);
create index if not exists profiles_employee_id_idx on public.profiles (employee_id);

update public.profiles p set email = lower(u.email)
from auth.users u
where u.id = p.id and p.email is distinct from lower(u.email);

-- Accounts from any other domain (e.g. personal Gmail) lose access.
update public.profiles set is_active = false
where is_active and not public.is_company_email(email);

-- ── First sign-in ────────────────────────────────────────────────────────────
-- Refuses non-company accounts (Supabase then cancels the sign-up, and the app shows
-- "use your company account"), and starts the profile from the directory when the person
-- is already in it.
create or replace function public.init_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
 v_email text := lower(coalesce(new.email, ''));
 d public.staff_directory%rowtype;
begin
 if not public.is_company_email(v_email) then
   raise exception 'Only company Google Workspace accounts can sign in (got %)', v_email;
 end if;
 select * into d from public.staff_directory where email = v_email;
 insert into public.profiles
   (id, display_name, role, avatar_url, email, job_title, department, employee_id,
    managed_by_google, is_active)
 values (
   new.id,
   coalesce(nullif(d.full_name, ''), new.raw_user_meta_data->>'full_name',
            new.raw_user_meta_data->>'name', v_email),
   coalesce(d.crm_role, 'production'),
   coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture'),
   v_email,
   d.job_title,
   public.match_staff_department(d.department),
   d.employee_id,
   d.email is not null,
   -- In the directory: active only if in a CRM group and not suspended.
   -- Not in it (sync not running yet): active, as before.
   case when d.email is null then true else d.crm_role is not null and not d.suspended end
 );
 return new;
end $$;

-- ── Directory changes → profiles ─────────────────────────────────────────────
create or replace function public.apply_directory_to_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 update public.profiles set
   display_name = coalesce(nullif(new.full_name, ''), display_name),
   role = coalesce(new.crm_role, role),
   job_title = new.job_title,
   department = public.match_staff_department(new.department),
   employee_id = new.employee_id,
   managed_by_google = true,
   is_active = new.crm_role is not null and not new.suspended
 where email = new.email;
 return new;
end $$;
drop trigger if exists apply_directory_to_profile on public.staff_directory;
create trigger apply_directory_to_profile after insert or update on public.staff_directory
for each row execute function public.apply_directory_to_profile();

-- A person removed from the directory (deleted in Google) loses access.
create or replace function public.remove_directory_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 update public.profiles set is_active = false where email = old.email;
 return old;
end $$;
drop trigger if exists remove_directory_profile on public.staff_directory;
create trigger remove_directory_profile after delete on public.staff_directory
for each row execute function public.remove_directory_profile();

-- ── Edits from the app ───────────────────────────────────────────────────────
-- auth.uid() is set for requests made as a signed-in user and null for the directory sync and
-- the SQL Editor, so only app edits are restricted here.
create or replace function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null then return new; end if;
 if new.id = auth.uid() and new.role is distinct from old.role then
   raise exception 'You cannot change your own role';
 end if;
 if new.email is distinct from old.email
    or new.job_title is distinct from old.job_title
    or new.employee_id is distinct from old.employee_id
    or new.managed_by_google is distinct from old.managed_by_google then
   raise exception 'Email, job title and employee ID come from Google Workspace';
 end if;
 if old.managed_by_google
    and (new.role is distinct from old.role or new.department is distinct from old.department) then
   raise exception 'This person''s role and department are managed in Google Workspace';
 end if;
 return new;
end $$;

-- ── Role checks ignore non-company accounts ──────────────────────────────────
create or replace function public.current_role() returns public.app_role
language sql security definer stable set search_path = '' as $$
 select role from public.profiles
 where id = auth.uid() and is_active = true and public.is_company_email(email);
$$;
