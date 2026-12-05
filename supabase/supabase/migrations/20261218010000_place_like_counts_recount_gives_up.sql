-- MESITA-5635 — the likes recount cannot stall likes or sign-ups (Genesis J2,
-- point 29; follow-up of MESITA-5587, migration 20261207130000).
--
-- place_like_counts_recount() holds consumers and place_activity against
-- writes (SHARE ROW EXCLUSIVE) while it counts. Until now it waited for those
-- locks without limit, and every like, unlike, sign-up and profile write
-- queued behind the waiting lock for as long as it waited. Its cron ran at
-- 00:05 UTC on 1 January: 18:05 on 31 December in Mexico City.
--
-- WHAT CHANGES
--   It gives up.   lock_timeout is 3 seconds for the length of the call (a
--                  function setting, put back when the call ends). A lock it
--                  cannot get in that time ends the call with SQLSTATE 55P03
--                  (lock_not_available), its transaction rolls back, the lock
--                  it already held is released, and no count is touched. The
--                  longest it can hold writes back is two waits, 6 seconds, plus the
--                  count itself (milliseconds today; no timeout bounds it).
--                  The next run, or a call by hand, repairs the counts.
--   The hour.      Every day at 10:10 UTC, 04:10 in Mexico City (UTC-6 all
--                  year, no daylight saving), instead of once a year. On live
--                  data it is a count over a few hundred rows; a run that gave
--                  up is made good the next morning, not the next January;
--                  and a member who turns 19 by the year counts from the
--                  morning of 1 January. No other job runs at that minute.
--
-- THE ORDER OF THE LOCKS: consumers, then place_activity. Unchanged, and now
-- written down with where it was read. Only a table lock that a write takes
-- (ROW EXCLUSIVE) waits on the recount's; a row read for share or for a
-- foreign key takes ROW SHARE, which does not.
--   A like, an unlike (consumer-activity-track, _shared/social/
--     activity-record.ts: one upsert or one delete, each its own transaction)
--     writes place_activity and only reads its member (the foreign key, and
--     internal.place_activity_to_like_counts: select … for share). It takes
--     one of the two locks, so it cannot be half of a cycle.
--   A change of standing (update consumers; internal.consumers_to_like_counts)
--     writes consumers and only reads place_activity. One lock too.
--   A hard-deleted account (delete from consumers) writes consumers and then,
--     by place_activity's foreign key (on delete cascade, 20261020010000),
--     place_activity: consumers first, the recount's own order.
--   No SQL function writes place_activity, and no Edge Function writes it and
--     then consumers in one transaction (each PostgREST call is its own).
-- So the recount never holds a lock a writer needs while waiting for one that
-- writer holds. A future transaction that wrote place_activity and then
-- consumers would break that; the 3 seconds still bound the wait, but
-- Postgres's deadlock check (1 second) could end the guest's write first.
-- Such a transaction takes consumers first, or stays two transactions.
--
-- KNOWN AND LEFT AS IS
--   Several likes in one transaction, in no fixed place order, can deadlock
--     with a change of standing of the same member (the change locks the
--     counter rows in place order). Rare: no caller writes two likes in one
--     transaction today. Postgres ends one side; the count stays correct.
--   The before-delete trigger on consumers takes the likes off before the row
--     is gone. A future trigger that skipped the delete would leave those
--     counts one low until the next recount. No such trigger exists.
--
-- Additive and safe on live data: one function replaced in place (create or
-- replace, same signature, same answer), one cron job rescheduled. It takes no
-- table lock and does not run the recount. Idempotent.
--
-- Rollback: re-run place_like_counts_recount() from
-- 20261207130000_place_like_counts.sql, then
--   select cron.unschedule('place-like-counts-recount');
--   select cron.schedule('place-like-counts-recount', '5 0 1 1 *',
--     $$select public.place_like_counts_recount()$$);

create or replace function public.place_like_counts_recount()
returns integer
language plpgsql
security definer
set search_path = public
set lock_timeout = '3s'
as $$
declare
  v_changed integer;
begin
  -- No like and no change of standing lands while the counts are read and
  -- written. Members first, then likes: the order a hard-deleted account
  -- takes them, the one writer that takes both. Each lock waits at most
  -- lock_timeout (3s, set on the function), then the call ends with 55P03.
  lock table public.consumers in share row exclusive mode;
  lock table public.place_activity in share row exclusive mode;

  with truth as (
    select a.place_id, count(*)::integer as likes
      from public.place_activity a
      join public.consumers c on c.id = a.consumer_id
     where a.kind = 'saved'
       and not a.quiet
       and public.place_like_shown(c)
     group by a.place_id
  ),
  fixed as (
    insert into public.place_like_counts as k (place_id, likes)
    select t.place_id, t.likes from truth t
    on conflict (place_id) do update
      set likes = excluded.likes, updated_at = now()
      where k.likes <> excluded.likes
    returning 1
  ),
  emptied as (
    update public.place_like_counts k
       set likes = 0, updated_at = now()
     where k.likes <> 0
       and not exists (select 1 from truth t where t.place_id = k.place_id)
    returning 1
  )
  select (select count(*) from fixed) + (select count(*) from emptied) into v_changed;

  return v_changed;
end;
$$;

comment on function public.place_like_counts_recount() is
  'MESITA-5587, MESITA-5635: sets every place''s like count to the number of its shown likes and answers how many counts it changed. The daily run (10:10 UTC; a member turns 19 by the year with no write) and the repair door. Locks consumers, then place_activity; a lock it cannot get in 3 seconds ends it with 55P03 and changes nothing. service_role only.';

revoke execute on function public.place_like_counts_recount() from public, anon, authenticated;
grant execute on function public.place_like_counts_recount() to service_role;

-- ━━━ Every day at 04:10 in Mexico City ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Kill switch: select cron.unschedule('place-like-counts-recount');

select cron.unschedule('place-like-counts-recount')
where exists (select 1 from cron.job where jobname = 'place-like-counts-recount');

select cron.schedule(
  'place-like-counts-recount',
  '10 10 * * *',
  $$select public.place_like_counts_recount()$$
);
