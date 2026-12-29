-- Dabaran CRM · who can use each shared mailbox.
-- Run in the Supabase SQL Editor after 0020_emails_youre_on.sql. Safe to run more than once.
--
-- Shared addresses (e.g. projects@dabaran.com) are added by an Admin in Integrations → Gmail
-- mailboxes. Admins now choose who can use each one, from the same place:
--   read  → its conversations appear in that person's Inbox
--   send  → they can also reply and write new email from it
-- Admins can also remove a shared address (its copies leave the CRM; Gmail isn't touched).
-- Personal mailboxes stay their owner's only. Every change is in the audit log.

alter table public.audit_log drop constraint if exists audit_log_action_check;
alter table public.audit_log add constraint audit_log_action_check
 check (action in ('role_changed','department_changed','access_removed','access_restored',
                   'pm_assigned','pm_reassigned','project_created','payment_recorded',
                   'mail_import_off','mail_import_on','accounts_linked','accounts_unlinked',
                   'mailbox_access_changed','mailbox_removed'));

-- p_access: 'none' | 'read' | 'send' (send includes read).
create or replace function public.set_mailbox_access(p_mailbox uuid, p_member uuid, p_access text)
returns void language plpgsql security definer set search_path = '' as $$
declare
 v_box public.mailboxes%rowtype;
 v_before text := 'none';
 v_name text;
 label constant jsonb := '{"none":"no access","read":"can read","send":"can read and send"}';
begin
 if public.current_role() is distinct from 'admin' then
   raise exception 'Only Admins can do this';
 end if;
 if p_access not in ('none', 'read', 'send') then
   raise exception 'Access must be none, read or send';
 end if;
 select * into v_box from public.mailboxes where id = p_mailbox;
 if not found then raise exception 'Mailbox not found'; end if;
 if v_box.kind <> 'shared' then
   raise exception 'Only shared mailboxes can be given to other people; personal mail stays its owner''s';
 end if;
 select coalesce(nullif(display_name, ''), email) into v_name
 from public.profiles where id = p_member;
 if v_name is null then raise exception 'Staff member not found'; end if;
 if p_access <> 'none'
    and not exists (select 1 from public.profiles where id = p_member and is_active) then
   raise exception '% doesn''t have CRM access', v_name;
 end if;

 select case when p.can_send then 'send' when p.can_read then 'read' else 'none' end
 into v_before
 from public.mailbox_permissions p where p.mailbox_id = p_mailbox and p.member_id = p_member;
 v_before := coalesce(v_before, 'none');
 if v_before = p_access then return; end if;

 if p_access = 'none' then
   delete from public.mailbox_permissions where mailbox_id = p_mailbox and member_id = p_member;
 else
   insert into public.mailbox_permissions (mailbox_id, member_id, can_read, can_send)
   values (p_mailbox, p_member, true, p_access = 'send')
   on conflict (mailbox_id, member_id) do update
     set can_read = true, can_send = excluded.can_send;
 end if;

 perform public.write_audit('mailbox_access_changed', v_name,
   v_box.address || ': ' || (label->>v_before) || ' → ' || (label->>p_access));
end $$;
revoke all on function public.set_mailbox_access(uuid, uuid, text) from public, anon;
grant execute on function public.set_mailbox_access(uuid, uuid, text) to authenticated;

-- Remove a shared address and its copies (mail other mailboxes also hold stays).
create or replace function public.remove_shared_mailbox(p_mailbox uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
 v_box public.mailboxes%rowtype;
begin
 if public.current_role() is distinct from 'admin' then
   raise exception 'Only Admins can do this';
 end if;
 select * into v_box from public.mailboxes where id = p_mailbox;
 if not found then return; end if;
 if v_box.kind <> 'shared' then
   raise exception 'Personal mailboxes are removed by keeping that person''s Gmail out (People & Roles)';
 end if;
 perform public.purge_mailbox(p_mailbox);
 perform public.write_audit('mailbox_removed', v_box.address,
   'Shared mailbox removed from the CRM; its copies removed (Gmail itself untouched)');
end $$;
revoke all on function public.remove_shared_mailbox(uuid) from public, anon;
grant execute on function public.remove_shared_mailbox(uuid) to authenticated;
