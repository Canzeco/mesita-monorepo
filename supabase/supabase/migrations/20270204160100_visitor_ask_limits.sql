-- MESITA-7170 — a visitor with no account may talk to Memo on mesita.ai.
--
-- Every turn is a paid model call, so consumer-memo-ask takes two slots
-- (limit_take) before any model or Google call when nobody is signed in:
--
--   ask_turns_per_visitor_day   15 a day per address (a keyed hash of it):
--                               a long look for tonight's place.
--   ask_turns_visitors_day      500 a day, every visitor together: the most
--                               the open door can cost, however many
--                               addresses ask.
--
-- Additive and idempotent: on conflict do nothing, so a re-run never puts
-- back a number Pato changed in Admin › Limits.

insert into public.app_limits (key, max, window_seconds) values
  ('ask_turns_per_visitor_day', 15, 86400),
  ('ask_turns_visitors_day', 500, 86400)
on conflict (key) do nothing;
