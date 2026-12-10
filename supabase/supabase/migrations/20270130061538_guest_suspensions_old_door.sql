-- MESITA-6596: the old consumer-web-* functions (phone builds 11, 14 and 15)
-- run a frozen _shared/core/request.ts whose refuseSuspended reads
-- guest_suspensions. MESITA-5513 dropped that name, so the check errored, the
-- error was only logged, and a suspended guest was let through. A read-only
-- pass-through view brings the check back for every frozen bundle at once,
-- with no redeploy. Only service_role (the functions' admin client) reads it.
-- It leaves with the other old names when MESITA-5883 retires the old door.

create view public.guest_suspensions with (security_invoker = true) as
  select * from public.consumer_suspensions;
comment on view public.guest_suspensions is
  'Read-only old name of consumer_suspensions for the frozen consumer-web-* functions (MESITA-6596). Dropped by MESITA-5883.';
revoke all on public.guest_suspensions from public, anon, authenticated, service_role;
grant select on public.guest_suspensions to service_role;
