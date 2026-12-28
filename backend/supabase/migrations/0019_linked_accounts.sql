-- Dabaran CRM · one person, two Google accounts.
-- Run in the Supabase SQL Editor after 0018_kinetic_flow_clients.sql. Safe to run more than once.
--
-- Some staff have an account on both Workspaces (dabaran.com and kinetic-flow.com). When both
-- accounts have the same Employee ID in Google Admin, People & Roles suggests linking them and
-- an Admin approves it once. After that:
--   • the person is one CRM person: their main account (role, tasks, notifications);
--   • the other account's Gmail comes into the main account's Inbox under its own address,
--     and replies can be sent from it;
--   • signing in with the other account opens the main account's dashboard (the API swaps the
--     session: backend/src/routes/session.ts);
--   • the other account's own CRM profile, if it ever signed in, is switched off.
-- The Admin approval matters: whoever administers one Workspace can set Employee IDs there,
-- and that alone must not be enough to reach a mailbox in the other Workspace.

-- ── 1. The links ─────────────────────────────────────────────────────────────
create table if not exists public.account_links (
 linked_email text primary key check (linked_email = lower(linked_email)),
 main_email text not null check (main_email = lower(main_email) and main_email <> linked_email),
 linked_by uuid references public.profiles(id) on delete set null,
 linked_at timestamptz not null default now()
);
create index if not exists account_links_main_idx on public.account_links (main_email);
alter table public.account_links enable row level security;
revoke insert, update, delete on public.account_links from anon, authenticated;
grant select on public.account_links to authenticated;
drop policy if exists account_links_read on public.account_links;
create policy account_links_read on public.account_links for select to authenticated
 using (public.current_role() = 'admin'
        or main_email = (select p.email from public.profiles p where p.id = auth.uid()));

create or replace function public.is_linked_account(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists (select 1 from public.account_links where linked_email = lower(p_email));
$$;

alter table public.audit_log drop constraint if exists audit_log_action_check;
alter table public.audit_log add constraint audit_log_action_check
 check (action in ('role_changed','department_changed','access_removed','access_restored',
                   'pm_assigned','pm_reassigned','project_created','payment_recorded',
                   'mail_import_off','mail_import_on','accounts_linked','accounts_unlinked'));

-- ── 2. Linking and unlinking (Admins) ────────────────────────────────────────
create or replace function public.link_accounts(p_main text, p_linked text)
returns void language plpgsql security definer set search_path = '' as $$
declare
 v_main text := lower(btrim(p_main));
 v_linked text := lower(btrim(p_linked));
 dm public.staff_directory%rowtype;
 dl public.staff_directory%rowtype;
 v_owner uuid;
begin
 if public.current_role() is distinct from 'admin' then
   raise exception 'Only Admins can do this';
 end if;
 if v_main = v_linked then
   raise exception 'Choose two different accounts';
 end if;
 select * into dm from public.staff_directory where email = v_main;
 if not found then
   raise exception '% isn''t in the Google directory yet. Sync from Google first.', v_main;
 end if;
 select * into dl from public.staff_directory where email = v_linked;
 if not found then
   raise exception '% isn''t in the Google directory yet. Sync from Google first.', v_linked;
 end if;
 if nullif(btrim(dm.employee_id), '') is null
    or lower(btrim(dm.employee_id)) is distinct from lower(btrim(dl.employee_id)) then
   raise exception '% and % don''t have the same Employee ID in Google Admin', v_main, v_linked;
 end if;
 if exists (select 1 from public.account_links where linked_email = v_main) then
   raise exception '% is already linked to another main account', v_main;
 end if;
 if exists (select 1 from public.account_links where main_email = v_linked) then
   raise exception '% is the main account for other accounts. Unlink those first.', v_linked;
 end if;
 if exists (select 1 from public.account_links
            where linked_email = v_linked and main_email <> v_main) then
   raise exception '% is already linked to another main account', v_linked;
 end if;

 insert into public.account_links (linked_email, main_email, linked_by)
 values (v_linked, v_main, auth.uid())
 on conflict (linked_email) do nothing;
 if not found then return; end if;

 -- The other account stops being a person of its own.
 update public.profiles set is_active = false where email = v_linked and is_active;
 -- Mail already imported for it is the same person's: it moves to the main account.
 select id into v_owner from public.profiles where email = v_main;
 if v_owner is not null then
   update public.mailboxes set owner_id = v_owner
   where address = v_linked and kind = 'personal';
 end if;

 perform public.write_audit('accounts_linked',
   coalesce(nullif(dm.full_name, ''), v_main),
   v_linked || ' linked to ' || v_main || ' (same Employee ID)');
end $$;
revoke all on function public.link_accounts(text, text) from public, anon;
grant execute on function public.link_accounts(text, text) to authenticated;

create or replace function public.unlink_account(p_linked text)
returns void language plpgsql security definer set search_path = '' as $$
declare
 v_linked text := lower(btrim(p_linked));
 v_main text;
 v_box uuid;
begin
 if public.current_role() is distinct from 'admin' then
   raise exception 'Only Admins can do this';
 end if;
 delete from public.account_links where linked_email = v_linked returning main_email into v_main;
 if v_main is null then return; end if;

 -- Its mail leaves the main account's Inbox (mail other mailboxes also hold stays).
 for v_box in select id from public.mailboxes where address = v_linked and kind = 'personal' loop
   perform public.purge_mailbox(v_box);
 end loop;
 -- If it ever signed in on its own, Google decides its access again.
 update public.profiles p set is_active = d.crm_role is not null and not d.suspended
 from public.staff_directory d
 where d.email = v_linked and p.email = v_linked;

 perform public.write_audit('accounts_unlinked',
   coalesce((select nullif(display_name, '') from public.profiles where email = v_main), v_main),
   v_linked || ' no longer linked to ' || v_main);
end $$;
revoke all on function public.unlink_account(text) from public, anon;
grant execute on function public.unlink_account(text) to authenticated;

-- ── 3. A linked account is never a CRM person of its own ─────────────────────
-- Same as 0004, plus: linked accounts start switched off.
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
   not public.is_linked_account(v_email)
   and case when d.email is null then true else d.crm_role is not null and not d.suspended end
 );
 return new;
end $$;

-- Same as 0004, plus: the hourly sync never switches a linked account back on.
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
               and not public.is_linked_account(new.email)
 where email = new.email;
 return new;
end $$;

-- ── 4. Mailboxes ─────────────────────────────────────────────────────────────
-- Same as 0015, plus linked accounts: connected once the main account has signed in, owned by
-- the main account, and kept out when either address is kept out of the CRM.
create or replace function public.ensure_staff_mailboxes(p_domain text)
returns void language plpgsql security definer set search_path = '' as $$
begin
 insert into public.mailboxes (provider, address, display_name, kind, owner_id, connection_status)
 select 'google', d.email, d.full_name, 'personal', p.id, 'connected'
 from public.staff_directory d
 join public.profiles p on p.email = d.email and p.is_active
 where d.email like '%@' || lower(p_domain) and d.crm_role is not null and not d.suspended
   and not exists (select 1 from public.mail_import_exclusions x where x.email = d.email)
 on conflict (provider, address) do update
   set display_name = excluded.display_name,
       owner_id = excluded.owner_id,
       connection_status = case when public.mailboxes.connection_status = 'disconnected'
                                then 'connected' else public.mailboxes.connection_status end;

 insert into public.mailboxes (provider, address, display_name, kind, owner_id, connection_status)
 select 'google', l.linked_email, coalesce(nullif(d.full_name, ''), l.linked_email), 'personal',
        p.id, 'connected'
 from public.account_links l
 join public.staff_directory d on d.email = l.linked_email and not d.suspended
 join public.profiles p on p.email = l.main_email and p.is_active
 where l.linked_email like '%@' || lower(p_domain)
   and not exists (select 1 from public.mail_import_exclusions x
                   where x.email in (l.linked_email, l.main_email))
 on conflict (provider, address) do update
   set display_name = excluded.display_name,
       owner_id = excluded.owner_id,
       connection_status = case when public.mailboxes.connection_status = 'disconnected'
                                then 'connected' else public.mailboxes.connection_status end;

 update public.mailboxes m set connection_status = 'disconnected'
 where m.kind = 'personal' and m.address like '%@' || lower(p_domain)
   and m.connection_status <> 'disconnected'
   and not (
     -- Someone's own mailbox.
     (exists (select 1 from public.staff_directory d
              join public.profiles p on p.email = d.email and p.is_active
              where d.email = m.address and d.crm_role is not null and not d.suspended)
      and not exists (select 1 from public.mail_import_exclusions x where x.email = m.address))
     -- A linked account's mailbox.
     or exists (select 1 from public.account_links l
                join public.staff_directory d on d.email = l.linked_email and not d.suspended
                join public.profiles p on p.email = l.main_email and p.is_active
                where l.linked_email = m.address
                  and not exists (select 1 from public.mail_import_exclusions x
                                  where x.email in (l.linked_email, l.main_email))));
end $$;
revoke all on function public.ensure_staff_mailboxes(text) from public, anon, authenticated;
grant execute on function public.ensure_staff_mailboxes(text) to service_role;

-- Same as 0015, plus: keeping someone's Gmail out also removes their linked accounts' mail.
create or replace function public.set_mail_import(p_email text, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
 v_email text := lower(btrim(p_email));
 v_box uuid;
 v_name text;
begin
 if public.current_role() is distinct from 'admin' then
   raise exception 'Only Admins can do this';
 end if;
 if v_email !~ '^[^@\s]+@[^@\s]+$' then
   raise exception 'Not a valid email address';
 end if;
 v_name := coalesce(
   (select nullif(display_name, '') from public.profiles where email = v_email),
   (select nullif(full_name, '') from public.staff_directory where email = v_email),
   v_email);

 if p_on then
   delete from public.mail_import_exclusions where email = v_email;
   if found then
     perform public.write_audit('mail_import_on', v_name, 'Gmail can be imported into the CRM');
   end if;
   return;
 end if;

 insert into public.mail_import_exclusions (email, excluded_by)
 values (v_email, auth.uid())
 on conflict (email) do nothing;
 if found then
   perform public.write_audit('mail_import_off', v_name,
                              'Gmail kept out of the CRM; copies already imported removed');
 end if;
 for v_box in select id from public.mailboxes
              where kind = 'personal'
                and (address = v_email
                     or address in (select linked_email from public.account_links
                                    where main_email = v_email)) loop
   perform public.purge_mailbox(v_box);
 end loop;
end $$;
revoke all on function public.set_mail_import(text, boolean) from public, anon;
grant execute on function public.set_mail_import(text, boolean) to authenticated;
