-- MESITA-7602 (B10): the bids promo's server side goes. Bids are live
-- (MESITA-7601) and B5's sender ran once on 2026-12-21 with 0 guests in
-- bid_interest, so the list of who asked is no longer needed.
--
--   · bid_interest_tell(integer): B5's one write, spent.
--   · bid_interest: the guests who pressed "Tell me when it's ready".
--
-- The `bids_open` notification kind and its one-per-guest index stay: they are
-- harmless with no writer, and the phone learns to draw the kind (MESITA-7607).

drop function if exists public.bid_interest_tell(integer);
drop table if exists public.bid_interest;
