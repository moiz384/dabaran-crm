-- Dabaran CRM · keep chosen people's Gmail out of the CRM.
-- Run in the Supabase SQL Editor after 0014_task_status_alerts.sql. Safe to run more than once.
--
-- Some people's mailboxes hold sensitive mail (e.g. the directors). An Admin can mark them in
-- People & Roles so their Gmail is never imported: no mailbox is connected for them when they
-- sign in, and any copies already in the CRM are removed (nothing changes in Gmail itself).
-- They still see shared mailboxes they're given, project emails and conversations assigned to
-- them, and still get notification alerts in their Gmail inbox.
--
-- Kept by email address, so it works before the person has ever signed in.

create table if not exists public.mail_import_exclusions (
 email text primary key check (email = lower(email)),
 excluded_by uuid references public.profiles(id) on delete set null,
 excluded_at timestamptz not null default now()
);
alter table public.mail_import_exclusions enable row level security;
revoke insert, update, delete on public.mail_import_exclusions from anon, authenticated;
grant select on public.mail_import_exclusions to authenticated;
drop policy if exists mail_import_exclusions_admin_read on public.mail_import_exclusions;
create policy mail_import_exclusions_admin_read on public.mail_import_exclusions
 for select to authenticated using (public.current_role() = 'admin');

-- The audit log records these changes too.
alter table public.audit_log drop constraint if exists audit_log_action_check;
alter table public.audit_log add constraint audit_log_action_check
 check (action in ('role_changed','department_changed','access_removed','access_restored',
                   'pm_assigned','pm_reassigned','project_created','payment_recorded',
                   'mail_import_off','mail_import_on'));

-- Admins only: p_on = false keeps their Gmail out (and removes what's already copied in);
-- p_on = true lets it be imported again the next time they open the Inbox.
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
 -- Remove their personal mailbox and its copies (mail other mailboxes also hold stays).
 for v_box in select id from public.mailboxes
              where address = v_email and kind = 'personal' loop
   perform public.purge_mailbox(v_box);
 end loop;
end $$;
revoke all on function public.set_mail_import(text, boolean) from public, anon;
grant execute on function public.set_mail_import(text, boolean) to authenticated;

-- Same as 0008, but never connects an excluded person's mailbox.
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

 update public.mailboxes m set connection_status = 'disconnected'
 where m.kind = 'personal' and m.address like '%@' || lower(p_domain)
   and m.connection_status <> 'disconnected'
   and (not exists (select 1 from public.staff_directory d
                    join public.profiles p on p.email = d.email and p.is_active
                    where d.email = m.address and d.crm_role is not null and not d.suspended)
        or exists (select 1 from public.mail_import_exclusions x where x.email = m.address));
end $$;
revoke all on function public.ensure_staff_mailboxes(text) from public, anon, authenticated;
grant execute on function public.ensure_staff_mailboxes(text) to service_role;
