-- MESITA-6512: place_vouchers_on stops counting Welcome.
--
-- Welcome is gone for the MVP (MESITA-6212): no app sells it and
-- business-payment-set refuses switching it on, but place_vouchers_on
-- (20261222153100) still added place_settings.voucher_welcome to a place's
-- offer points. Production, read 2026-12-09: 0 of 1 place_settings rows have
-- voucher_welcome on, so no live read changes.
--
-- The signature stays (boolean x5, p_welcome still the second argument and
-- now ignored): its callers, catalog_rank_lanes and map_rank_lanes, pass
-- ps.voucher_welcome, and changing the arguments would mean rewriting both.
-- `create or replace` keeps the grants; they are restated to match
-- 20261222153100 exactly. Language, volatility and search_path are unchanged.
--
-- The voucher_welcome column stays: the callers above, the Welcome guards in
-- consumer-voucher-buy and business-payment-set, and pgTAP still name it. It
-- goes with the contract-drops migration (docs/credits/buy-credits.md).

create or replace function public.place_vouchers_on(
  p_admin_off boolean,
  p_welcome boolean,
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
                    + case when coalesce(p_1000, false) then 1 else 0 end
                    + case when coalesce(p_5000, false) then 1 else 0 end)
         end;
$function$;

revoke all on function public.place_vouchers_on(boolean, boolean, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.place_vouchers_on(boolean, boolean, boolean, boolean, boolean) to service_role;
comment on function public.place_vouchers_on(boolean, boolean, boolean, boolean, boolean) is
  'MESITA-5647, MESITA-6512: how many of a place''s three voucher switches are on (200, 1000, 5000), 0 while Mesita switched its vouchers off (place_settings.admin_vouchers_off). p_welcome is ignored: Welcome is gone (MESITA-6212); the argument stays so callers keep their shape. Read by catalog_rank_lanes and map_rank_lanes (offer_points). Pure: reads no table. Service role only.';
