-- MESITA-5969 (Genesis M3, the starting set of limits) — two more limits.
--
-- consumer-places-suggest serves callers with no session, and
-- consumer-geocode-reverse asks for one only for a pin: every call is a paid
-- Google request. Each now takes one slot of its limit (limit_take) before
-- Google is asked, counted per caller: the signed-in user's id, else a keyed
-- hash of the caller's address. A refusal is logged in app_limit_hits.
--
--   google_suggests_per_caller_hour    600 an hour: the search bar asks once
--                                       per pause in typing, so even heavy
--                                       honest searching stays far below it.
--   reverse_geocodes_per_caller_hour   300 an hour: the Home sheet names the
--                                       guest's spot once a visit and a pin
--                                       picker asks at most 20 times.
--
-- Additive and idempotent: on conflict do nothing, so a re-run never puts
-- back a number Pato changed in Admin › Limits.

insert into public.app_limits (key, max, window_seconds) values
  ('google_suggests_per_caller_hour',  600, 3600),
  ('reverse_geocodes_per_caller_hour', 300, 3600)
on conflict (key) do nothing;
