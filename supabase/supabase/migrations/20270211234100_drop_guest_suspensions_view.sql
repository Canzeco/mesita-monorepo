-- MESITA-5883: drop public.guest_suspensions, the always-empty view the old
-- consumer-web-* functions read (MESITA-6596, MESITA-7614). Those functions are
-- deleted, so nothing reads the name.
--
-- Production, read-only, 2026-12-26: the view returns no row by definition; no
-- function, view, policy or cron command names it.
--
-- Lock: ACCESS EXCLUSIVE on the view only; lock_timeout is 3s.
--
-- Rollback: a follow-up migration:
--   create view public.guest_suspensions with (security_invoker = true) as
--     select null::uuid as id, null::uuid as consumer_id, null::uuid as place_id,
--            null::integer as closures, null::timestamptz as suspended_at,
--            null::timestamptz as reinstated_at, null::uuid as reinstated_by
--      where false;
--   revoke all on public.guest_suspensions from public, anon, authenticated, service_role;
--   grant select on public.guest_suspensions to service_role;
--   comment on view public.guest_suspensions is 'Always empty: the old name the frozen consumer-web-* functions read (MESITA-6596, MESITA-7614). Dropped by MESITA-5883.';

set lock_timeout = '3s';

-- contract-drop-ok: unused always empty; its last readers, the consumer-web-* functions, are deleted (MESITA-5883)
drop view if exists public.guest_suspensions;

reset lock_timeout;
