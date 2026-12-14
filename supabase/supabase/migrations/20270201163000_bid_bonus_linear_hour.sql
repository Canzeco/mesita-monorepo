-- MESITA-6953 — A bid's bonus falls in a straight line over the whole hour
-- (Pato, 2026-12-14: "bids is a linear fall from 50% to 20%, 1% each 2
-- minutes").
--
-- Before: the bonus fell 2 points a minute from 50% to 20% by minute 15, then
-- held at 20% for 45 minutes (MESITA-6777: decay 200, hold_min 45).
--
--   bid_config.decay_bps_per_min 200 → 50 (1 point every 2 minutes),
--   hold_min 45 → 0. wallet_bid_open's expires_at = now + (start - floor) /
--   decay + hold_min = 30 / 0.5 + 0 = 60 minutes, as before: the bonus
--   reaches 20% exactly when the bid ends. The column defaults follow. The
--   start, the floor and the least places stay; no key is renamed or dropped.
--
-- wallet_bid_team_stage_due needs no change: the halfway push (35%) moves to
-- minute 30 by itself, and the last push stays 5 minutes before expires_at.
--
-- Bids are off (the `bids` flag); this changes only the rule they turn on
-- with. A bid live when this runs keeps the numbers it was sent with.
--
-- Safe on live data and idempotent: defaults and one row set to fixed values.
-- Rollback: update bid_config set decay_bps_per_min = 200, hold_min = 45; the
-- column defaults back to 200 and 45.

alter table public.bid_config
  alter column decay_bps_per_min set default 50,
  alter column hold_min set default 0;

update public.bid_config
   set decay_bps_per_min = 50, hold_min = 0, updated_at = now()
 where id
   and (decay_bps_per_min, hold_min) is distinct from (50, 0);

comment on table public.bid_config is
  'MESITA-6542, MESITA-6646, MESITA-6777, MESITA-6953: the Bids numbers, one row. A bid starts at start_bps (50%) and its bonus falls decay_bps_per_min (half a point, so 1 point every 2 minutes) a minute down to floor_bps (20%), then stays there hold_min (0) minutes; it lives (start_bps - floor_bps) / decay_bps_per_min + hold_min minutes (60), reaching 20% as it ends. A guest sends one bid to min_places (2) to max_places (10) places. Each bid keeps the numbers it was sent with, so a change moves only bids sent after it. EF-only.';
