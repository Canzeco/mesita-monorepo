-- MESITA-7899: a signed-in guest can no longer overwrite or delete an object in
-- the consumer-avatars bucket, and public.consumer_avatar_folder_ok(text) goes.
--
-- The policies consumer_avatars_owner_update and consumer_avatars_owner_delete
-- on storage.objects let the `authenticated` role update and delete avatar
-- objects. No client has ever done either:
--   - the phone app (apps/mobile/shared/src/features/identity/avatar.ts) and
--     every earlier uploader in git history (all refs, apps/ and packages/)
--     call storage.upload(path, bytes, { upsert: false }) and getPublicUrl
--     only: one INSERT under a new name per photo. `upsert: true` never
--     existed in a client; the only client .remove() in history was the web
--     consoles' menu-file cleanup, on the menu buckets;
--   - Edge Functions, the retired ones still deployed included, reach the
--     bucket with the service role, which bypasses RLS: the replaced photo's
--     delete (profile-update.ts), the account delete and the Instagram copy;
--   - the bucket has no SELECT policy, so the Storage API's upsert and remove,
--     which read the object as the caller first, could not have worked.
-- consumer_avatar_folder_ok is named by one object, the delete policy
-- (pg_depend, every policy body, every prosrc, views, cron.job, triggers,
-- column defaults and constraints read on production: no other).
--
-- The INSERT policy consumer_avatars_owner_insert is untouched: a new photo is
-- still one upload. Dropping a policy only removes access (default deny).
-- DROP POLICY takes a brief ACCESS EXCLUSIVE lock on storage.objects and
-- rewrites nothing. Idempotent: every drop is `if exists`.
--
-- Production, read-only, 2026-12-25 (PostgreSQL 17.6), before:
--   pg_policies on storage.objects, all four rows, all PERMISSIVE to {authenticated}:
--     business_avatars_owner_insert  INSERT  (kept)
--     consumer_avatars_owner_insert  INSERT  (kept)
--     consumer_avatars_owner_update  UPDATE
--       qual:       ((bucket_id = 'consumer-avatars'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text))
--       with_check: ((bucket_id = 'consumer-avatars'::text) AND (name ~ (('^'::text || (( SELECT auth.uid() AS uid))::text) || '/[0-9]+-[0-9a-f-]{36}\.(jpg|png|webp)$'::text)))
--     consumer_avatars_owner_delete  DELETE
--       qual:       ((bucket_id = 'consumer-avatars'::text) AND consumer_avatar_folder_ok((storage.foldername(name))[1]))
--   public.consumer_avatar_folder_ok(text): owner postgres,
--     proacl {postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}
--
-- Rollback: a follow-up migration runs, function first, then the policies:
--   create or replace function public.consumer_avatar_folder_ok(p_folder text)
--    returns boolean
--    language sql
--    stable security definer
--    set search_path to 'pg_catalog', 'public', 'pg_temp'
--   as $function$
--     select p_folder is not null
--        and auth.uid() is not null
--        and (p_folder = auth.uid()::text
--             or exists (select 1 from public.consumers c where c.id = auth.uid() and c.avatar_key::text = p_folder));
--   $function$;
--   revoke all on function public.consumer_avatar_folder_ok(text) from public, anon;
--   grant execute on function public.consumer_avatar_folder_ok(text) to authenticated, service_role;
--   comment on function public.consumer_avatar_folder_ok(text) is
--     'MESITA-6174 Whether a consumer-avatars folder is the caller''s: their auth user id (older builds, existing photos) or their avatar_key. For the bucket''s owner policies.';
--   create policy "consumer_avatars_owner_update" on storage.objects
--     for update to authenticated
--     using (bucket_id = 'consumer-avatars'
--            and (storage.foldername(name))[1] = (select auth.uid())::text)
--     with check (bucket_id = 'consumer-avatars'
--            and name ~ ('^' || (select auth.uid())::text || '/[0-9]+-[0-9a-f-]{36}\.(jpg|png|webp)$'));
--   create policy "consumer_avatars_owner_delete" on storage.objects
--     for delete to authenticated
--     using (bucket_id = 'consumer-avatars'
--            and public.consumer_avatar_folder_ok((storage.foldername(name))[1]));

-- Policies first: the delete policy depends on the function.
drop policy if exists "consumer_avatars_owner_update" on storage.objects;
drop policy if exists "consumer_avatars_owner_delete" on storage.objects;

drop function if exists public.consumer_avatar_folder_ok(text);

do $verify$
begin
  if exists (
    select 1 from pg_policy
     where polrelid = 'storage.objects'::regclass
       and polname in ('consumer_avatars_owner_update', 'consumer_avatars_owner_delete')
  ) then
    raise exception 'a consumer-avatars update or delete policy survived';
  end if;

  if not exists (
    select 1 from pg_policy
     where polrelid = 'storage.objects'::regclass
       and polname = 'consumer_avatars_owner_insert'
       and polcmd = 'a'
  ) then
    raise exception 'consumer_avatars_owner_insert is missing: guests could not upload a photo';
  end if;

  if to_regprocedure('public.consumer_avatar_folder_ok(text)') is not null then
    raise exception 'consumer_avatar_folder_ok survived';
  end if;
end
$verify$;
