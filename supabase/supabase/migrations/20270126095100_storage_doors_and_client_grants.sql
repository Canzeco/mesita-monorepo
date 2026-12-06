-- MESITA-6196 (Super Audit): the storage doors and the client grants match what runs.
--
--   1. consumer-avatars: nobody lists a guest's folder any more (the public
--      read policy goes; public object URLs keep working), and an upload must
--      carry the name the clients write: <uid>/<epoch ms>-<uuid>.<jpg|png|webp>.
--      The Instagram copy (instagram-*) is written by the service role, which
--      skips RLS, so no client name covers it.
--   2. menu-images and menu-pdfs: empty buckets nothing writes. Their eight
--      policies and both buckets go.
--   3. The nine *_admin_* write policies on place-images, menu-images and
--      menu-pdfs have no client caller (admin uploads run through Edge
--      Functions with the service role). They go, and is_super_admin() stops
--      being executable by every signed-in guest. realtime_place_listener is
--      SECURITY DEFINER, so its call to is_super_admin() runs as the owner.
--   4. consumers: no client reads the table (the Edge Functions answer the
--      guest's own row), so authenticated loses SELECT and the self policy.
--   5. place_family_keys: the stored keys only (text[]); every caller passed
--      null for the other two arguments. Callers are rewritten in place, the
--      three-argument function goes, and the new one is service_role only.
--
-- Additive and idempotent: every statement can run twice.

-- ══════════════════════════════════════════════════════════════════════════
-- 1. consumer-avatars
-- ══════════════════════════════════════════════════════════════════════════

drop policy if exists "consumer_avatars_public_read" on storage.objects;

drop policy if exists "consumer_avatars_owner_insert" on storage.objects;
create policy "consumer_avatars_owner_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'consumer-avatars'
    and name ~ ('^' || (select auth.uid())::text || '/[0-9]+-[0-9a-f-]{36}\.(jpg|png|webp)$')
  );

drop policy if exists "consumer_avatars_owner_update" on storage.objects;
create policy "consumer_avatars_owner_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'consumer-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'consumer-avatars'
    and name ~ ('^' || (select auth.uid())::text || '/[0-9]+-[0-9a-f-]{36}\.(jpg|png|webp)$')
  );

-- ══════════════════════════════════════════════════════════════════════════
-- 2 + 3. Dead buckets and the nine admin write policies
-- ══════════════════════════════════════════════════════════════════════════

drop policy if exists "menu_images_public_read" on storage.objects;
drop policy if exists "menu_pdfs_public_read" on storage.objects;

drop policy if exists "place_images_admin_insert" on storage.objects;
drop policy if exists "place_images_admin_update" on storage.objects;
drop policy if exists "place_images_admin_delete" on storage.objects;
drop policy if exists "menu_images_admin_insert" on storage.objects;
drop policy if exists "menu_images_admin_update" on storage.objects;
drop policy if exists "menu_images_admin_delete" on storage.objects;
drop policy if exists "menu_pdfs_admin_insert" on storage.objects;
drop policy if exists "menu_pdfs_admin_update" on storage.objects;
drop policy if exists "menu_pdfs_admin_delete" on storage.objects;

-- storage.protect_delete lets a delete through only when
-- storage.allow_delete_query is 'true' for the transaction (the pattern of
-- 20261011015923_drop_ticket_proofs_bucket.sql). A bucket that holds a file
-- refuses instead of orphaning it.
do $drop_menu_buckets$
begin
  if exists (select 1 from storage.objects where bucket_id in ('menu-images', 'menu-pdfs')) then
    raise exception 'menu-images or menu-pdfs still holds objects; empty them through the Storage API first';
  end if;

  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.buckets where id in ('menu-images', 'menu-pdfs');
end $drop_menu_buckets$;

-- Signed-in guests no longer probe the admin allowlist through it.
revoke execute on function public.is_super_admin() from public, anon, authenticated;
grant execute on function public.is_super_admin() to service_role;

-- ══════════════════════════════════════════════════════════════════════════
-- 4. consumers: no direct client read
-- ══════════════════════════════════════════════════════════════════════════

drop policy if exists "consumers_select_self" on public.consumers;
revoke select on table public.consumers from authenticated;

-- ══════════════════════════════════════════════════════════════════════════
-- 5. place_family_keys(text[])
-- ══════════════════════════════════════════════════════════════════════════

create or replace function public.place_family_keys(stored text[])
returns text[]
language sql
stable
set search_path to 'public'
as $function$
  select coalesce(nullif(stored, '{}'::text[]), array['undefined']::text[]);
$function$;

comment on function public.place_family_keys(text[]) is
  'MESITA-6196: the stored Mesita Families of a place, or {undefined} when none are stored. Service role only.';

revoke all on function public.place_family_keys(text[]) from public, anon, authenticated;
grant execute on function public.place_family_keys(text[]) to service_role;

-- Every function that still calls the three-argument form is rewritten
-- through its own definition: CREATE OR REPLACE keeps its owner, grants and
-- comment.
do $rewrite_callers$
declare
  fn record;
  def text;
begin
  for fn in
    select p.oid
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname <> 'place_family_keys'
       and p.prosrc ~ 'place_family_keys\(\s*[A-Za-z_.]+\s*,\s*null::jsonb\s*,\s*null::text\s*\)'
  loop
    def := regexp_replace(
      pg_get_functiondef(fn.oid),
      'place_family_keys\(\s*([A-Za-z_.]+)\s*,\s*null::jsonb\s*,\s*null::text\s*\)',
      'place_family_keys(\1)',
      'g');
    execute def;
  end loop;

  if exists (
    select 1 from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname <> 'place_family_keys'
       and p.prosrc ~ 'place_family_keys\([^)]*,'
  ) then
    raise exception 'a function still calls the three-argument place_family_keys';
  end if;
end $rewrite_callers$;

drop function if exists public.place_family_keys(text[], jsonb, text);

-- ══════════════════════════════════════════════════════════════════════════
-- Postflight
-- ══════════════════════════════════════════════════════════════════════════

do $postflight$
begin
  if exists (select 1 from storage.buckets where id in ('menu-images', 'menu-pdfs')) then
    raise exception 'a menu bucket survived';
  end if;

  if exists (
    select 1 from pg_policy
     where polrelid = 'storage.objects'::regclass
       and (polname like 'menu\_%' or polname like 'place\_images\_admin\_%' or polname = 'consumer_avatars_public_read')
  ) then
    raise exception 'a retired storage policy survived';
  end if;

  if (select count(*) from pg_policy
       where polrelid = 'storage.objects'::regclass
         and polname in ('consumer_avatars_owner_insert', 'consumer_avatars_owner_update', 'consumer_avatars_owner_delete')) <> 3 then
    raise exception 'a consumer-avatars owner policy is missing: guests could not change their photo';
  end if;

  if has_function_privilege('authenticated', 'public.is_super_admin()', 'EXECUTE')
     or has_function_privilege('anon', 'public.is_super_admin()', 'EXECUTE') then
    raise exception 'is_super_admin is still executable by a client role';
  end if;

  if has_table_privilege('authenticated', 'public.consumers', 'SELECT') then
    raise exception 'authenticated still reads public.consumers';
  end if;

  if has_function_privilege('anon', 'public.place_family_keys(text[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.place_family_keys(text[])', 'EXECUTE') then
    raise exception 'place_family_keys is executable by a client role';
  end if;

  if to_regprocedure('public.place_family_keys(text[],jsonb,text)') is not null then
    raise exception 'the three-argument place_family_keys survived';
  end if;
end $postflight$;
