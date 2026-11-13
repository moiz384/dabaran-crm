-- Dabaran CRM · profile photos.
-- Run in the Supabase SQL Editor after 0001_crm_core.sql.
--
-- Photos live in the public "avatars" storage bucket, one folder per user: avatars/<user id>/…
-- Everyone signed in can see everyone's photo; each person can only change their own.

-- ── Profile column ───────────────────────────────────────────────────────────
alter table public.profiles add column if not exists avatar_url text;

-- New accounts start with their sign-in provider's photo (Google sends avatar_url/picture).
create or replace function public.init_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 insert into public.profiles (id,display_name,role,avatar_url)
 values (
   new.id,
   -- Google sends full_name; OIDC providers such as Zoho send name. Fall back to the email address.
   coalesce(new.raw_user_meta_data->>'full_name',new.raw_user_meta_data->>'name',new.email,''),
   'production',
   coalesce(new.raw_user_meta_data->>'avatar_url',new.raw_user_meta_data->>'picture')
 );
 return new;
end $$;

-- Existing accounts: fill in the provider photo where no photo is set yet.
update public.profiles p
set avatar_url = coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture')
from auth.users u
where u.id = p.id and p.avatar_url is null;

-- ── Storage bucket ───────────────────────────────────────────────────────────
-- Public read (photos are shown to the whole team); 2 MB max; images only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Each signed-in user may list/upload/replace/delete files only in their own folder.
drop policy if exists avatars_own_select on storage.objects;
drop policy if exists avatars_own_insert on storage.objects;
drop policy if exists avatars_own_update on storage.objects;
drop policy if exists avatars_own_delete on storage.objects;
create policy avatars_own_select on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid()::text));
create policy avatars_own_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid()::text));
create policy avatars_own_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid()::text))
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid()::text));
create policy avatars_own_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid()::text));

-- ── Setting your own photo ───────────────────────────────────────────────────
-- Profiles are otherwise admin-only to update (roles!), so users change ONLY their photo
-- through this function. It accepts null (remove) or a public URL inside the caller's own
-- avatars folder on Supabase Storage — never an arbitrary external image.
create or replace function public.set_my_avatar(p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
 if v_uid is null then raise exception 'Sign in is required'; end if;
 if p_url is not null and p_url !~ (
   '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/avatars/' || v_uid::text || '/[A-Za-z0-9._-]+$'
 ) then
   raise exception 'Invalid avatar URL';
 end if;
 update public.profiles set avatar_url = p_url where id = v_uid;
end $$;
revoke all on function public.set_my_avatar(text) from public, anon;
grant execute on function public.set_my_avatar(text) to authenticated;
