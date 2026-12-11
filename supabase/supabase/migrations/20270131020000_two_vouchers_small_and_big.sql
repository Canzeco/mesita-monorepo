-- MESITA-6667 (Pato, 2026-12-11: "(Small: $200MX: 10% Bonus). (Big: $2000MX:
-- 20% Bonus). JUST THAT."): Buy Credits sells two vouchers.
--   Small  voucher_200   MX$200    US$10   CA$10   +10%
--   Big    voucher_5000  MX$2,000  US$100  CA$100  +20%
-- Medium (voucher_1000) goes off sale in code (OFF_SALE_VOUCHERS), the way
-- Welcome did (MESITA-6212); its key, its switch column and its numbers stay,
-- so the ladder CHECKs (Small <= Medium <= Big) still hold: Medium keeps
-- MX$1,000 / US$50 / CA$50 at +20%, which is 5x the new base.
-- The MX$10,000 +50% Big is gone for the MVP (docs/credits/not-built-and-gone.md
-- says why, and that it may return). Big's bonus now equals a bid's floor
-- (bid_config.floor_bps, 20%), so no fixed voucher pays more than a bid.
-- Only the package row and its seeds move: a stored purchase keeps the price
-- and the bonus it was bought with. Pato dictated these numbers, so the row
-- is set whatever it held.

update public.cashback_defaults
   set big_bonus_bps = 2000,
       voucher_base_cents = '{"mxn": 20000, "usd": 1000, "cad": 1000}'::jsonb,
       medium_price_mult = 5,
       big_price_mult = 10,
       voucher_prices_cents = '{"mxn": {"voucher_200": 20000, "voucher_1000": 100000, "voucher_5000": 200000}, "usd": {"voucher_200": 1000, "voucher_1000": 5000, "voucher_5000": 10000}, "cad": {"voucher_200": 1000, "voucher_1000": 5000, "voucher_5000": 10000}}'::jsonb,
       preview_order = '{voucher_welcome,voucher_5000,voucher_200,voucher_1000}'::text[],
       updated_at = now(),
       updated_by = 'MESITA-6667'
 where id;

alter table public.cashback_defaults
  alter column big_bonus_bps set default 2000,
  alter column voucher_base_cents set default '{"mxn": 20000, "usd": 1000, "cad": 1000}'::jsonb,
  alter column welcome_price_mult set default 1,
  alter column small_price_mult set default 1,
  alter column medium_price_mult set default 5,
  alter column big_price_mult set default 10,
  alter column voucher_prices_cents set default '{"mxn": {"voucher_200": 20000, "voucher_1000": 100000, "voucher_5000": 200000}, "usd": {"voucher_200": 1000, "voucher_1000": 5000, "voucher_5000": 10000}, "cad": {"voucher_200": 1000, "voucher_1000": 5000, "voucher_5000": 10000}}'::jsonb,
  alter column preview_order set default '{voucher_welcome,voucher_5000,voucher_200,voucher_1000}'::text[];

-- The rank's offer count (catalog_rank_lanes, map_rank_lanes: offer_points)
-- no longer counts Medium: a switch that sells nothing earns no rank. The
-- signature stays, so every caller keeps its shape; p_1000 is ignored.
create or replace function public.place_vouchers_on(
  p_admin_off boolean,
  p_200 boolean,
  p_1000 boolean,
  p_5000 boolean)
returns integer
language sql
immutable
set search_path = ''
as $function$
  select case when coalesce(p_admin_off, false) then 0
              else (case when coalesce(p_200, false) then 1 else 0 end
                    + case when coalesce(p_5000, false) then 1 else 0 end)
         end;
$function$;

comment on function public.place_vouchers_on(boolean, boolean, boolean, boolean) is
  'MESITA-5647, MESITA-6514, MESITA-6667: how many of a place''s two selling voucher switches are on (200, 5000), 0 while Mesita switched its vouchers off (place_settings.admin_vouchers_off). p_1000 is ignored: Medium is off sale (MESITA-6667); the argument stays so callers keep their shape. Read by catalog_rank_lanes and map_rank_lanes (offer_points). Pure: reads no table. Service role only.';

-- A stored Medium switch sells nothing; clear it so no place reads an offer
-- on that it cannot sell, and Prepayments follows the two that do. Turning a
-- switch off passes every guard on place_settings (they check the turn to On).
update public.place_settings
   set voucher_1000 = false,
       prepayments = (voucher_200 or voucher_5000)
 where voucher_1000;
