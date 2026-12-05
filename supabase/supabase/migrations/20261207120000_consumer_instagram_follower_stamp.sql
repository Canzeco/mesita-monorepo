-- MESITA-5589 (Genesis J4 build task 2; C4): a guest's Instagram follower
-- count is optional, and it is stored with the time it was read or not at
-- all. Null means unknown: the likes ranking reads its configured default.
--
-- 1. Live rows: 9 of 10 counts had no read time (production read,
--    2026-12-04); none had a time without a count. Each takes the time its
--    handle was saved, which is when the spec says the count is read.
-- 2. A trigger keeps the pair in step on every writer: a changed handle
--    clears both unless the same write carries a fresh read, and a cleared
--    count clears its time. The functions live before this deploys clear the
--    count without naming the time (Disconnect, account deletion), so they
--    keep working through the deploy window.
-- 3. A CHECK refuses a count without a time and a time without a count.
--
-- No writer of a count exists yet: nothing here reads Instagram.

update public.consumer_instagram
   set instagram_synced_at = coalesce(instagram_verified_at, now())
 where instagram_followers_count is not null
   and instagram_synced_at is null;

update public.consumer_instagram
   set instagram_synced_at = null
 where instagram_followers_count is null
   and instagram_synced_at is not null;

create or replace function internal.consumer_instagram_follower_stamp()
returns trigger
language plpgsql
set search_path = public
as $function$
begin
  -- The count was read for the old handle. A write that changes the handle
  -- and brings its own read moves the time, and is kept.
  if new.instagram_handle is distinct from old.instagram_handle
     and new.instagram_synced_at is not distinct from old.instagram_synced_at then
    new.instagram_followers_count := null;
    new.instagram_synced_at := null;
  end if;
  if new.instagram_followers_count is null and old.instagram_followers_count is not null then
    new.instagram_synced_at := null;
  end if;
  return new;
end;
$function$;

revoke all on function internal.consumer_instagram_follower_stamp() from public, anon, authenticated;

drop trigger if exists consumer_instagram_follower_stamp on public.consumer_instagram;
create trigger consumer_instagram_follower_stamp
  before update on public.consumer_instagram
  for each row execute function internal.consumer_instagram_follower_stamp();

alter table public.consumer_instagram
  drop constraint if exists consumer_instagram_follower_stamp_check;
alter table public.consumer_instagram
  add constraint consumer_instagram_follower_stamp_check
    check ((instagram_followers_count is null) = (instagram_synced_at is null));

comment on column public.consumer_instagram.instagram_followers_count is
  'Optional (MESITA-5589). Null = unknown: the likes ranking reads discovery_config.social.unknownFollowers. Set only with instagram_synced_at.';
comment on column public.consumer_instagram.instagram_synced_at is
  'When instagram_followers_count was read (MESITA-5589). Null exactly when the count is.';
