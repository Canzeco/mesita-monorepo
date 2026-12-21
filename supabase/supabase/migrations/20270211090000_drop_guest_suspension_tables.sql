-- MESITA-7614 — the contract step of MESITA-7275.
--
-- MESITA-7275 removed every reader and writer of the dormant guest
-- auto-suspension and is live. Production held 0 rows in consumer_suspensions
-- and consumer_bill_closures when this was written (checked 2026-12-21).
--
-- consumer_bill_closures stays one more deploy: the deployed account close
-- still counts it as history, and this PR stops that. MESITA-7633 drops it.
--
-- guest_suspensions stays as a name: the old consumer-web-* functions that
-- old phone builds still call read it on every request (MESITA-6596). It is
-- now a view that is always empty, so no guest is ever found suspended. It
-- leaves with the other old names when MESITA-5883 retires the old door.

drop view if exists public.guest_suspensions;
-- contract-drop-ok: #7345
drop table if exists public.consumer_suspensions;

create view public.guest_suspensions with (security_invoker = true) as
  select null::uuid as id,
         null::uuid as consumer_id,
         null::uuid as place_id,
         null::integer as closures,
         null::timestamptz as suspended_at,
         null::timestamptz as reinstated_at,
         null::uuid as reinstated_by
   where false;
comment on view public.guest_suspensions is
  'Always empty: the old name the frozen consumer-web-* functions read (MESITA-6596, MESITA-7614). Dropped by MESITA-5883.';
revoke all on public.guest_suspensions from public, anon, authenticated, service_role;
grant select on public.guest_suspensions to service_role;
