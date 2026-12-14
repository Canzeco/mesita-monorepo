-- MESITA-6924 — public.place_vouchers_on goes from the schema.
--
-- MESITA-6911 (20270201123700_payment_points_and_lanes.sql, PR #6720) moved
-- catalog_rank_lanes and map_rank_lanes to place_payment_points, the 0-to-3
-- count of Small, Big and Bids, and kept the old voucher count under the
-- contract-drops rule (MESITA-5427) until that deploy was live. It went live
-- 2026-12-14: this is the contract drop. No Edge Function, app or Render job
-- calls it.
--
-- The guard refuses the drop if any function in public still names it.
--
-- ROLLBACK: re-create it from 20270131020000_two_vouchers_small_and_big.sql.

do $$
declare
  v_reader text;
begin
  select string_agg(p.oid::regprocedure::text, ', ') into v_reader
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname <> 'place_vouchers_on'
     and position('place_vouchers_on' in p.prosrc) > 0;
  if v_reader is not null then
    raise exception 'MESITA-6924: place_vouchers_on is still read by %', v_reader;
  end if;
end $$;

drop function if exists public.place_vouchers_on(boolean, boolean, boolean, boolean);
