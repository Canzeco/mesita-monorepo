-- MESITA-6188: the per-place daily place-call meter counted a call the moment
-- the engine tried to place it, so a call that never rang (not placed, or no
-- line to place it on) still cost the place one of its daily calls. The engine
-- now takes that count back through this function. Additive and idempotent:
-- a new function, never below zero, and a missing row changes nothing.

create or replace function public.reservation_call_counter_release(pid uuid, local_day date)
returns integer
language sql
security definer
set search_path = public
as $$
  update reservation_call_counters
  set calls = greatest(calls - 1, 0)
  where place_id = pid and day = local_day
  returning calls;
$$;

revoke all on function public.reservation_call_counter_release(uuid, date) from public, anon, authenticated;
grant execute on function public.reservation_call_counter_release(uuid, date) to service_role;

comment on function public.reservation_call_counter_release(uuid, date) is
  'Takes one count back from the per-place daily reservation-call meter for a call that never rang (MESITA-6188).';
