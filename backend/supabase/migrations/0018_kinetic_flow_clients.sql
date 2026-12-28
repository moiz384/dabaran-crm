-- Dabaran CRM · kinetic-flow.com mailboxes can email clients too.
-- Run in the Supabase SQL Editor after 0017_open_editing.sql. Safe to run more than once.
--
-- Both company Workspaces (dabaran.com and kinetic-flow.com) now talk to clients, so a reply
-- or new email from a kinetic-flow.com mailbox may go to any address. my_mailboxes() reads
-- this flag, so the change applies straight away; nothing else needs to run.

update public.workspace_domains
set can_email_clients = true
where domain = 'kinetic-flow.com';
