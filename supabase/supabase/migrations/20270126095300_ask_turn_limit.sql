-- MESITA-6161 (Super Audit) — one more limit.
--
-- consumer-memo-ask runs one paid OpenAI turn, and often Google lookups
-- through the Chat Agent, per message. It now takes one slot of this limit
-- (limit_take) before any model or Google call, counted per signed-in member.
-- A refusal is a 429 and is logged in app_limit_hits.
--
--   ask_turns_per_member_day   60 a day: a long honest conversation is a
--                               few dozen messages; 60 stays far above it and
--                               far below a runaway script's cost.
--
-- Additive and idempotent: on conflict do nothing, so a re-run never puts
-- back a number Pato changed in Admin › Limits.

insert into public.app_limits (key, max, window_seconds) values
  ('ask_turns_per_member_day', 60, 86400)
on conflict (key) do nothing;
