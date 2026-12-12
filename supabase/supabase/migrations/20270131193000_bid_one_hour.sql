-- MESITA-6777 — A bid is open for 1 hour (Pato, 2026-12-11 evening: "it's
-- open by 1 hour").
--
-- Before: the bonus fell 2 points a minute from 50% to 20% and the bid ended
-- there, at 15 minutes (MESITA-6762, hold_min 0).
--
--   bid_config.hold_min 0 → 45. The fall stays 15 minutes (50% → 20% at 2
--   points a minute); the bonus then holds at 20% for 45 minutes, so
--   wallet_bid_open's expires_at = now + (start - floor) / decay + hold_min
--   is 60 minutes. The column default follows. The start, the floor, the fall
--   and the least places stay; no key is renamed or dropped.
--
-- wallet_bid_team_stage_due already counts the last 5 minutes from
-- expires_at (MESITA-6762), so the team's third push moves to minute 55 by
-- itself; the halfway push stays at minute 7.5.
--
-- A bid live when this runs keeps the numbers and the end it was sent with.
--
-- Safe on live data and idempotent: a default and one row set to a fixed
-- value.
-- Rollback: update bid_config set hold_min = 0; alter column hold_min set
-- default 0.

alter table public.bid_config
  alter column hold_min set default 45;

update public.bid_config
   set hold_min = 45, updated_at = now()
 where id
   and hold_min is distinct from 45;

comment on table public.bid_config is
  'MESITA-6542, MESITA-6646, MESITA-6762, MESITA-6777: the Bids numbers, one row. A bid starts at start_bps (50%) and its bonus falls decay_bps_per_min (2 points) a minute down to floor_bps (20%), then stays there hold_min (45) minutes; it lives (start_bps - floor_bps) / decay_bps_per_min + hold_min minutes (60). A guest sends one bid to min_places (2) to max_places (10) places. Each bid keeps the numbers it was sent with, so a change moves only bids sent after it. EF-only.';
