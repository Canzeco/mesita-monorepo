-- MESITA-6159 — Premier ad impressions and taps are counted once per viewer.
--
-- consumer-premier-ad-record is open to the public project key, so anyone
-- could inflate a paying place's impressions and taps. The function now takes
-- a slot of this limit per caller (the signed-in guest's id, else a keyed
-- hash of the address), with the act's ref = a hash of (caller, place, kind):
-- the same viewer's repeat inside the day takes no slot and counts nothing
-- (limit_take answers 'again'), and a caller past the number is refused and
-- logged in app_limit_hits. No money is billed per impression; the counts are
-- shown in the Premier panel.
--
--   premier_ad_records_per_caller_day   400 distinct (place, kind) acts a day:
--                                       a Home and a Map full of ads stays
--                                       far below it.
--
-- Additive and idempotent: on conflict do nothing, so a re-run never puts back
-- a number Pato changed in Admin › Limits.

insert into public.app_limits (key, max, window_seconds) values
  ('premier_ad_records_per_caller_day', 400, 86400)
on conflict (key) do nothing;
