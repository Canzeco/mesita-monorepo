-- MESITA-6305 — a daily cap on calls per caller number to the inbound line (a3).
--
-- Anyone can ring Mesita's reservation number, and every call bills
-- ElevenLabs and Twilio minutes. a3's first step (inbound_call_take →
-- agent-caller-identify, expect "call") takes one slot of this limit before
-- the call goes on; over it, a3 says one line and hangs up, and limit_take
-- logs the refusal in app_limit_hits. The subject is a keyed hash of the
-- caller's number and their local day (_shared/reservations/inbound-cap.ts),
-- so the count starts over at the caller's midnight.
--
--   inbound_calls_per_caller_day   5 a day: a place or a guest calls a
--                                  few times at most; a loop stops at 5.
--
-- Additive and idempotent: on conflict do nothing, so a re-run never puts
-- back a number Pato changed in Admin › Limits.

insert into public.app_limits (key, max, window_seconds) values
  ('inbound_calls_per_caller_day', 5, 86400)
on conflict (key) do nothing;
