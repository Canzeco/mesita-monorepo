-- MESITA-7275 — remove the dormant guest auto-suspension.
--
-- Nothing called consumer_bill_closed() (Pay has no waiter closing a bill),
-- so no closure was recorded and no guest was ever suspended: production
-- held 0 closures and 0 suspensions when this was written. The guest doors
-- stop reading consumer_suspensions (refuseSuspended is gone), and the two
-- admin functions that read or ended a suspension are deleted.
--
-- guest_suspensions stays as an empty, read-only name: the old consumer-web-*
-- functions that old phone builds still call read it on every call, and a
-- missing name would only log an error there. It goes with them.

drop function if exists public.consumer_bill_closed(uuid, uuid, timestamptz);

drop view if exists public.guest_suspensions;
drop table if exists public.consumer_bill_closures;
drop table if exists public.consumer_suspensions;

create view public.guest_suspensions with (security_invoker = true) as
  select null::uuid as id, null::uuid as consumer_id, null::uuid as place_id, null::integer as closures,
         null::timestamptz as suspended_at, null::timestamptz as reinstated_at, null::uuid as reinstated_by
   where false;
comment on view public.guest_suspensions is
  'MESITA-7275: always empty. Guests are never suspended; kept only so the old consumer-web-* functions read no error. Drop it with them.';
revoke all on public.guest_suspensions from public, anon, authenticated, service_role;
grant select on public.guest_suspensions to service_role;
