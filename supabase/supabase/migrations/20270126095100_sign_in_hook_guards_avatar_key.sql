-- MESITA-6174 (Super Audit fixes) — the sign-in SMS hook's guards, and a
-- shared avatar URL that no longer carries the member's auth user id.
--
-- 1. sign_in_codes_per_day: one global count of sign-in texts a day (SMS
--    pumping: a bot asking codes for many numbers stays under the per-number
--    hour limit). A row of app_limits, Pato's to edit in Admin > Limits;
--    deliverSignInCode takes one slot of it for a subject that is a keyed hash
--    of the constant "all", after the number's own slot.
-- 2. sign_in_hook_replays + sign_in_hook_first_seen: Standard Webhooks'
--    webhook-id of each hook call, kept a day; a repeat is refused.
-- 3. consumers.avatar_key: a random per-member folder name for consumer-avatars
--    (the object path was {auth uid}/..., so every shared avatar URL named the
--    member's user id). New uploads go under {avatar_key}/; the {uid}/ folder
--    stays accepted for older app builds and the photos already there.
--    Storage's owner policies accept either folder; the Instagram claim
--    functions that clear an Instagram copy match either folder too.
--
-- Additive and idempotent.

-- ━━━ 1 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.app_limits (key, max, window_seconds) values
  ('sign_in_codes_per_day', 2000, 86400)
on conflict (key) do nothing;

-- ━━━ 2 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table if not exists public.sign_in_hook_replays (
  webhook_id text primary key check (length(webhook_id) between 1 and 200),
  seen_at timestamptz not null default now()
);
create index if not exists sign_in_hook_replays_seen_at_idx on public.sign_in_hook_replays (seen_at);
alter table public.sign_in_hook_replays enable row level security;
revoke all on public.sign_in_hook_replays from public, anon, authenticated;

comment on table public.sign_in_hook_replays is
  'MESITA-6174 The webhook-id of each Send SMS hook call Auth made, kept a day: webhook-auth-sms-send refuses a repeat. RLS on, no policy: Edge Functions only.';

create or replace function public.sign_in_hook_first_seen(p_webhook_id text)
returns boolean
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_rows integer;
begin
  if p_webhook_id is null or btrim(p_webhook_id) = '' then
    raise exception 'sign_in_hook_first_seen: webhook id is required' using errcode = '22023';
  end if;
  delete from public.sign_in_hook_replays r
   where r.webhook_id in (select s.webhook_id from public.sign_in_hook_replays s
                           where s.seen_at < now() - interval '1 day'
                           order by s.seen_at limit 500 for update skip locked);
  insert into public.sign_in_hook_replays (webhook_id) values (p_webhook_id)
  on conflict (webhook_id) do nothing;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$function$;

revoke all on function public.sign_in_hook_first_seen(text) from public;
revoke execute on function public.sign_in_hook_first_seen(text) from anon, authenticated;
grant execute on function public.sign_in_hook_first_seen(text) to service_role;

comment on function public.sign_in_hook_first_seen(text) is
  'MESITA-6174 True the first time a webhook-id is seen (and records it), false on a repeat inside a day. Sweeps up to 500 rows older than a day. service_role only.';

-- ━━━ 3 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- No table rewrite: a volatile default added with the column rewrites the table
-- under ACCESS EXCLUSIVE. Add it bare, set the default (new rows only), then
-- backfill row by row; reads are never blocked. The column stays nullable and
-- every reader treats null as "use the auth user id folder".
alter table public.consumers add column if not exists avatar_key uuid;
alter table public.consumers alter column avatar_key set default gen_random_uuid();
update public.consumers set avatar_key = gen_random_uuid() where avatar_key is null;

comment on column public.consumers.avatar_key is
  'MESITA-6174 The member''s folder in the consumer-avatars bucket, random so a shared avatar URL never names the auth user id. Never written by a client; the owner reads it from the profile.';

create or replace function public.consumer_avatar_folder_ok(p_folder text)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select p_folder is not null
     and auth.uid() is not null
     and (p_folder = auth.uid()::text
          or exists (select 1 from public.consumers c where c.id = auth.uid() and c.avatar_key::text = p_folder));
$function$;

revoke all on function public.consumer_avatar_folder_ok(text) from public;
grant execute on function public.consumer_avatar_folder_ok(text) to authenticated;

comment on function public.consumer_avatar_folder_ok(text) is
  'MESITA-6174 Whether a consumer-avatars folder is the caller''s: their auth user id (older builds, existing photos) or their avatar_key. For the bucket''s owner policies.';

drop policy if exists "consumer_avatars_owner_insert" on storage.objects;
create policy "consumer_avatars_owner_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'consumer-avatars'
    and public.consumer_avatar_folder_ok((storage.foldername(name))[1])
  );

drop policy if exists "consumer_avatars_owner_update" on storage.objects;
create policy "consumer_avatars_owner_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'consumer-avatars'
    and public.consumer_avatar_folder_ok((storage.foldername(name))[1])
  )
  with check (
    bucket_id = 'consumer-avatars'
    and public.consumer_avatar_folder_ok((storage.foldername(name))[1])
  );

drop policy if exists "consumer_avatars_owner_delete" on storage.objects;
create policy "consumer_avatars_owner_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'consumer-avatars'
    and public.consumer_avatar_folder_ok((storage.foldername(name))[1])
  );

-- The Instagram claim functions clear the previous holder's Instagram copy by
-- its folder ('%/consumer-avatars/<uid>/instagram-%'). Patch each live body in
-- place so it matches the avatar_key folder too, whatever else the body says.
do $patch$
declare
  r record;
  d text;
  v_old_a constant text := $q$c.avatar_url ilike '%/consumer-avatars/' || c.id::text || '/instagram-%'$q$;
  v_new_a constant text := $q$c.avatar_url ilike any (array['%/consumer-avatars/' || c.id::text || '/instagram-%', '%/consumer-avatars/' || c.avatar_key::text || '/instagram-%'])$q$;
  v_old_b constant text := $q$avatar_url ilike '%/consumer-avatars/' || id::text || '/instagram-%'$q$;
  v_new_b constant text := $q$avatar_url ilike any (array['%/consumer-avatars/' || id::text || '/instagram-%', '%/consumer-avatars/' || avatar_key::text || '/instagram-%'])$q$;
begin
  for r in
    select p.oid
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind = 'f'
       and (position(v_old_a in p.prosrc) > 0 or position(v_old_b in p.prosrc) > 0)
  loop
    d := pg_get_functiondef(r.oid);
    d := replace(d, v_old_a, v_new_a);
    d := replace(d, v_old_b, v_new_b);
    execute d;
  end loop;
end
$patch$;
