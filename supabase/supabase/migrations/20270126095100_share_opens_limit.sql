-- MESITA-6162 — a limit on the public share-open tracker.
--
-- consumer-share-open-track is open to anyone and keys its row by a `visitor`
-- id the caller invents, so one script could write unlimited share_opens rows.
-- It now takes one slot of this limit (limit_take), counted per caller (the
-- signed-in user's id, else a keyed hash of the address), before the insert.
--
--   share_opens_per_caller_hour   120 an hour: a friend opens a few links;
--                                 shared wifi stays far below it.
--
-- Additive and idempotent: on conflict do nothing, so a re-run never puts
-- back a number Pato changed in Admin › Limits.

insert into public.app_limits (key, max, window_seconds) values
  ('share_opens_per_caller_hour', 120, 3600)
on conflict (key) do nothing;
