-- Dabaran CRM · initial database migration.
-- Run in Supabase SQL Editor or via `supabase db push` AFTER reviewing in your environment.
-- Never paste a Supabase service-role key into browser code.
-- gen_random_uuid() is built into PostgreSQL 13+, so no extension is needed.

create type public.app_role as enum ('admin','senior_pm','pm','production');
create type public.project_status as enum ('planning','in_progress','on_hold','completed');
create type public.task_status as enum ('todo','in_progress','blocked','completed');
create type public.task_priority as enum ('low','medium','high','urgent');
create type public.project_source as enum ('manual','payment_portal');
create type public.billing_type as enum ('one_time','recurring');

create table public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null default '',
 role public.app_role not null default 'production',
 department text,
 is_active boolean not null default true,
 created_at timestamptz not null default now()
);
create table public.clients (
 id uuid primary key default gen_random_uuid(),
 legal_name text not null,
 brand_name text not null default '',
 summary text not null default '',
 created_by uuid references public.profiles(id),
 created_at timestamptz not null default now()
);
create table public.projects (
 id uuid primary key default gen_random_uuid(),
 client_id uuid not null references public.clients(id),
 name text not null,
 category text not null,
 description text not null default '',
 budget_usd numeric(14,2) check (budget_usd is null or budget_usd >= 0),
 status public.project_status not null default 'planning',
 pm_id uuid references public.profiles(id),
 created_by uuid not null default auth.uid() references public.profiles(id),
 received_at timestamptz not null default now(),
 planned_start date,
 started_at timestamptz,
 due_date date,
 assigned_by uuid references public.profiles(id),
 assigned_at timestamptz,
 source public.project_source not null default 'manual',
 portal_payment_id text unique,
 created_at timestamptz not null default now(),
 constraint project_dates check (due_date is null or planned_start is null or due_date >= planned_start)
);
create index projects_pm_idx on public.projects(pm_id);
create index projects_client_idx on public.projects(client_id);
create index projects_due_idx on public.projects(due_date);

create table public.tasks (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references public.projects(id) on delete cascade,
 title text not null,
 requested_by text not null default '',
 purpose text not null default '',
 description text not null default '', -- Store safe Markdown; render as text or via sanitized Markdown renderer.
 created_by uuid not null default auth.uid() references public.profiles(id),
 assignee_id uuid not null references public.profiles(id),
 status public.task_status not null default 'todo',
 priority public.task_priority not null default 'medium',
 received_at timestamptz not null default now(),
 planned_start date,
 started_at timestamptz,
 due_date date,
 created_at timestamptz not null default now(),
 constraint task_dates check (due_date is null or planned_start is null or due_date >= planned_start)
);
create index tasks_project_idx on public.tasks(project_id);
create index tasks_assignee_idx on public.tasks(assignee_id);

create table public.task_activity (
 id uuid primary key default gen_random_uuid(),
 task_id uuid not null references public.tasks(id) on delete cascade,
 actor_id uuid not null references public.profiles(id),
 kind text not null check (kind in ('created','comment','status_changed')),
 message text not null,
 created_at timestamptz not null default now()
);
create index task_activity_task_time_idx on public.task_activity(task_id, created_at desc);
create table public.notifications (
 id uuid primary key default gen_random_uuid(),
 recipient_id uuid not null references public.profiles(id) on delete cascade,
 type text not null,
 title text not null,
 message text not null default '',
 target_id uuid not null,
 read_at timestamptz,
 resolved_at timestamptz,
 created_at timestamptz not null default now()
);
create index notifications_recipient_idx on public.notifications(recipient_id, created_at desc);
create index notifications_target_idx on public.notifications(target_id, type);
create table public.payments (
 id uuid primary key default gen_random_uuid(),
 external_payment_id text not null unique,
 client_id uuid not null references public.clients(id),
 project_id uuid references public.projects(id),
 amount numeric(14,2) not null check (amount>0),
 currency text not null default 'USD',
 billing public.billing_type not null,
 occurred_at timestamptz not null,
 created_at timestamptz not null default now()
);
create table public.integration_events (
 id uuid primary key default gen_random_uuid(),
 provider text not null,
 external_event_id text not null,
 processed_at timestamptz,
 status text not null default 'received',
 -- Do not store raw secrets/authorization headers or unredacted sensitive webhook payloads.
 error_summary text,
 unique(provider, external_event_id)
);

-- Foundation only: mailbox access and email sending are NOT active until provider OAuth is connected.
create table public.mailboxes (
 id uuid primary key default gen_random_uuid(),
 provider text not null check (provider in ('google','zoho')),
 address text not null,
 connection_status text not null default 'disconnected',
 unique(provider,address)
);
create table public.mailbox_permissions (
 mailbox_id uuid not null references public.mailboxes(id) on delete cascade,
 member_id uuid not null references public.profiles(id) on delete cascade,
 can_read boolean not null default false,
 can_send boolean not null default false,
 primary key(mailbox_id,member_id)
);

-- profile roles are assigned by Admin after sign-up (new accounts default to Production).
create or replace function public.init_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 insert into public.profiles (id,display_name,role)
 -- Google sends full_name; OIDC providers such as Zoho send name. Fall back to the email address.
 values (new.id,coalesce(new.raw_user_meta_data->>'full_name',new.raw_user_meta_data->>'name',new.email,''),'production');
 return new;
end $$;
create trigger after_auth_user_created after insert on auth.users for each row execute function public.init_profile();

create or replace function public.current_role() returns public.app_role
language sql security definer stable set search_path = '' as $$
 select role from public.profiles where id=auth.uid() and is_active=true;
$$;
create or replace function public.is_manager() returns boolean
language sql security definer stable set search_path = '' as $$
 select coalesce(public.current_role() in ('admin','senior_pm'), false);
$$;

alter table public.profiles enable row level security;
alter table public.clients enable row level security;
alter table public.projects enable row level security;
alter table public.tasks enable row level security;
alter table public.task_activity enable row level security;
alter table public.notifications enable row level security;
alter table public.payments enable row level security;
alter table public.integration_events enable row level security;
alter table public.mailboxes enable row level security;
alter table public.mailbox_permissions enable row level security;

-- Table access for signed-in users. Explicit so the migration does not depend on Supabase's
-- automatic grants; the row-level policies below still decide which rows each user may touch.
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
grant insert, update on public.clients, public.projects, public.tasks to authenticated;
grant insert on public.task_activity to authenticated;
grant update on public.profiles, public.notifications to authenticated;

-- Full company visibility is intentional: there is NO budget or project read-access approval.
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_admin_update on public.profiles for update to authenticated using (public.current_role()='admin') with check (public.current_role()='admin');
create policy clients_read on public.clients for select to authenticated using (true);
create policy clients_create on public.clients for insert to authenticated with check (created_by=auth.uid());
create policy clients_edit on public.clients for update to authenticated using (public.current_role()='admin' or created_by=auth.uid()) with check (public.current_role()='admin' or created_by=auth.uid());
create policy projects_read on public.projects for select to authenticated using (true);
create policy projects_create on public.projects for insert to authenticated with check (created_by=auth.uid() and source='manual');
create policy projects_edit_manager on public.projects for update to authenticated using (public.is_manager()) with check (public.is_manager());
create policy tasks_read on public.tasks for select to authenticated using (true);
create policy tasks_create on public.tasks for insert to authenticated with check (created_by=auth.uid());
create policy tasks_update on public.tasks for update to authenticated using (public.is_manager() or created_by=auth.uid() or assignee_id=auth.uid()) with check (public.is_manager() or created_by=auth.uid() or assignee_id=auth.uid());
create policy activity_read on public.task_activity for select to authenticated using (true);
create policy activity_comment on public.task_activity for insert to authenticated with check (actor_id=auth.uid() and kind='comment');
create policy notices_read on public.notifications for select to authenticated using (recipient_id=auth.uid());
create policy notices_mark_read on public.notifications for update to authenticated using (recipient_id=auth.uid()) with check (recipient_id=auth.uid());
create policy payments_read on public.payments for select to authenticated using (true);
create policy mailboxes_read on public.mailboxes for select to authenticated using (public.current_role()='admin' or exists(select 1 from public.mailbox_permissions p where p.mailbox_id=id and p.member_id=auth.uid() and p.can_read));
create policy mailbox_permissions_read on public.mailbox_permissions for select to authenticated using (member_id=auth.uid() or public.current_role()='admin');
-- Only trusted service-side integration handlers write payment, mailbox, or integration event tables.

-- Do not allow bypassing the PM queue or editing assignment fields directly.
create or replace function public.validate_project_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_role public.app_role;
begin
 select role into v_role from public.profiles where id=auth.uid();
 if tg_op='INSERT' then
   if new.status<>'planning' or new.started_at is not null or new.assigned_by is not null or new.assigned_at is not null then
     raise exception 'System-controlled project fields must use defaults';
   end if;
   if v_role='production' and new.pm_id is not null then raise exception 'Production cannot select PM during creation'; end if;
   if new.pm_id is not null and not exists(select 1 from public.profiles p where p.id=new.pm_id and p.role='pm') then
     raise exception 'Invalid project manager'; end if;
   if new.pm_id is not null then new.assigned_by=auth.uid(); new.assigned_at=now(); end if;
 elsif tg_op='UPDATE' then
   if new.pm_id is distinct from old.pm_id or new.assigned_by is distinct from old.assigned_by or new.assigned_at is distinct from old.assigned_at then
     -- coalesce: the setting is NULL unless the assign function set it, and NULL <> 'true' is not true.
     if coalesce(current_setting('app.allow_assign_pm',true),'') <> 'true' then
       raise exception 'Project manager assignment requires the assignment function';
     end if;
   end if;
   if old.started_at is null and new.status='in_progress' then new.started_at=now(); end if;
 end if;
 return new;
end $$;
create trigger validate_projects before insert or update on public.projects
for each row execute function public.validate_project_write();

-- PM assignment is atomic: concurrent Senior PMs cannot assign two people to one project.
create or replace function public.assign_pending_project_pm(p_project_id uuid,p_pm_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_project public.projects%rowtype;
declare v_actor uuid := auth.uid();
declare v_actor_role public.app_role;
declare v_assigned_by text;
declare v_assigned_to text;
begin
 select role into v_actor_role from public.profiles where id=v_actor and is_active=true;
 if v_actor_role is null or v_actor_role not in ('admin','senior_pm') then raise exception 'Not authorized to assign project managers'; end if;
 if not exists(select 1 from public.profiles where id=p_pm_id and role='pm' and is_active=true) then raise exception 'Select an active Project Manager'; end if;
 select * into v_project from public.projects where id=p_project_id for update;
 if not found then raise exception 'Project not found'; end if;
 if v_project.pm_id is not null then
   select display_name into v_assigned_by from public.profiles where id=v_project.assigned_by;
   select display_name into v_assigned_to from public.profiles where id=v_project.pm_id;
   return jsonb_build_object('status','already_assigned','assigned_by',v_assigned_by,'assigned_to',v_assigned_to,'pm_id',v_project.pm_id);
 end if;
 perform set_config('app.allow_assign_pm','true',true);
 update public.projects set pm_id=p_pm_id,assigned_by=v_actor,assigned_at=now() where id=p_project_id;
 perform set_config('app.allow_assign_pm','false',true);
 update public.notifications set resolved_at=now() where target_id=p_project_id and type='project_unassigned' and resolved_at is null;
 insert into public.notifications(recipient_id,type,title,message,target_id)
 values(p_pm_id,'project_assigned','Project assigned to you','You are now responsible for the project.',p_project_id);
 return jsonb_build_object('status','assigned','assigned_by',v_actor,'assigned_to',p_pm_id,'pm_id',p_pm_id);
end $$;
revoke all on function public.assign_pending_project_pm(uuid,uuid) from public;
grant execute on function public.assign_pending_project_pm(uuid,uuid) to authenticated;

create or replace function public.notify_new_unassigned_project() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.pm_id is null then
  insert into public.notifications (recipient_id,type,title,message,target_id)
  select p.id,'project_unassigned','Project needs a PM',new.name||' requires PM assignment.',new.id
  from public.profiles p where p.role='senior_pm' and p.is_active=true;
 end if;
 return new;
end $$;
create trigger project_assignment_alert after insert on public.projects for each row execute function public.notify_new_unassigned_project();

create or replace function public.task_status_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if tg_op='INSERT' then
   insert into public.task_activity(task_id,actor_id,kind,message)
   values(new.id,new.created_by,'created','Task created');
   if new.assignee_id<>new.created_by then
     insert into public.notifications(recipient_id,type,title,message,target_id)
     values(new.assignee_id,'task_assigned','New task assigned',new.title,new.id);
   end if;
 elsif tg_op='UPDATE' and new.status is distinct from old.status then
   if new.status='in_progress' and new.started_at is null then new.started_at=now(); end if;
   insert into public.task_activity(task_id,actor_id,kind,message)
   values(new.id,auth.uid(),'status_changed','Status changed to '||new.status::text);
 end if;
 return new;
end $$;
-- Separate before-update start timestamp from after-update logging to avoid changing NEW in an AFTER trigger.
create or replace function public.task_started_at() returns trigger
language plpgsql set search_path = '' as $$
begin
 if new.status='in_progress' and old.status is distinct from new.status and new.started_at is null then new.started_at=now(); end if;
 return new;
end $$;
create trigger task_set_start before update of status on public.tasks for each row execute function public.task_started_at();
create trigger task_log_create after insert on public.tasks for each row execute function public.task_status_audit();
create trigger task_log_status after update of status on public.tasks for each row execute function public.task_status_audit();

-- RLS doesn't grant anyone direct ability to create paid events. Only service credentials can.
comment on table public.payments is 'Verified payments only; webhook protocol is pending payment.dabaran.com API confirmation.';
comment on table public.mailboxes is 'Provider OAuth and mailbox sync are intentionally not connected in milestone 1.';
