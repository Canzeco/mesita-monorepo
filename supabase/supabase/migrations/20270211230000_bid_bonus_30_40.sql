-- MESITA-7787: a bid's fixed bonus is +30% on a Small Bid and +40% on a Big
-- Bid (Pato, 2026-12-24: "bids are only 30 and 40. never 50 nor 60. i don't
-- want to kill places"). They were +50% and +60% (MESITA-7662).
--
-- A change of numbers only. bid_config is a live config row: the values move,
-- no key does. A bid copies its bonus when it is sent, so a bid already sent
-- keeps the bonus it was sent with; no bid was live when this was written.
--
-- start_bps is the percent the Bid Bonus button prints on a place card and on
-- the place screen (bidTopPct, _shared/places/bid-bonus.ts). It stays equal to
-- the Small Bid's bonus, the least a bid pays, as it was at +50%. floor_bps
-- (2000) stays under it, as bid_config_floor_check asks.

update public.bid_config
   set small_bonus_bps = 3000,
       big_bonus_bps = 4000,
       start_bps = 3000,
       updated_at = now()
 where id;

alter table public.bid_config
  alter column small_bonus_bps set default 3000,
  alter column big_bonus_bps set default 4000;

comment on column public.bid_config.small_bonus_bps is
  'MESITA-7787: the fixed bonus of a Small Bid, in basis points (3000 = +30%). Copied onto each bid when it is sent.';
comment on column public.bid_config.big_bonus_bps is
  'MESITA-7787: the fixed bonus of a Big Bid, in basis points (4000 = +40%). Copied onto each bid when it is sent.';
comment on column public.bid_config.start_bps is
  'MESITA-7787: the percent the Bid Bonus button prints (bidTopPct), kept equal to small_bonus_bps (3000 = +30%). It was the falling bonus''s start for bids sent before MESITA-7662; no bid reads it.';
