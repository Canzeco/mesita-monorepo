-- MESITA-7259 — A bid goes to 2 to 20 places (Pato, 2026-12-17: "2 to 20
-- places", "edit limit then").
--
--   bid_config.max_places 10 → 20, and the column default follows.
--   wallet_bid_open reads the row, so nothing else moves. The least places
--   (2), the start, the floor, the fall and the hold stay; no key is renamed
--   or dropped. The table's check already allows 1 to 50.
--
-- Bids are off (the `bids` flag); this changes only the rule they turn on
-- with. A bid already sent keeps its places.
--
-- Safe on live data and idempotent: one default and one row set to a fixed
-- value. Rollback: update bid_config set max_places = 10; the column default
-- back to 10.

alter table public.bid_config alter column max_places set default 20;

update public.bid_config
   set max_places = 20, updated_at = now()
 where id
   and max_places is distinct from 20;

comment on table public.bid_config is
  'MESITA-6542, MESITA-6646, MESITA-6777, MESITA-6953, MESITA-7259: the Bids numbers, one row. A bid starts at start_bps (50%) and its bonus falls decay_bps_per_min (half a point, so 1 point every 2 minutes) a minute down to floor_bps (20%), then stays there hold_min (0) minutes; it lives (start_bps - floor_bps) / decay_bps_per_min + hold_min minutes (60), reaching 20% as it ends. A guest sends one bid to min_places (2) to max_places (20) places. Each bid keeps the numbers it was sent with, so a change moves only bids sent after it. EF-only.';
