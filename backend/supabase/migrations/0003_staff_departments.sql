-- Dabaran CRM · staff departments and Admin staff management.
-- Run in the Supabase SQL Editor after 0002_profile_avatars.sql.
--
-- Admins set each person's role and department in Settings → Staff (profiles_admin_update in
-- 0001 already limits profile edits to Admins). This adds:
--   • a fixed department list (same as the app's STAFF_DEPARTMENTS)
--   • a guard so nobody, Admins included, can change their OWN role from the app.
--     (The SQL Editor runs without a signed-in user, so it can still fix roles if needed.)

-- Clear any free-text department that isn't on the list before adding the rule.
update public.profiles
set department = null
where department is not null
  and department not in ('Management','PPC','Email Marketing','UI/UX Design','Development',
                         'SEO','Content','Video / Motion Design','Other');

alter table public.profiles drop constraint if exists profiles_department_valid;
alter table public.profiles add constraint profiles_department_valid check (
  department is null or department in ('Management','PPC','Email Marketing','UI/UX Design',
                                       'Development','SEO','Content','Video / Motion Design','Other')
);

create or replace function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.id = auth.uid() and new.role is distinct from old.role then
   raise exception 'You cannot change your own role';
 end if;
 return new;
end $$;

drop trigger if exists guard_profile_update on public.profiles;
create trigger guard_profile_update before update on public.profiles
for each row execute function public.guard_profile_update();
