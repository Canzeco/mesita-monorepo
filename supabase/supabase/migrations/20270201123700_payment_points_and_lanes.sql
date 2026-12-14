-- MESITA-6911: payment points count Small, Big and Bids (0 to 3), and the
-- Payments factor is (1 + points) ^ Payments exponent.
--
-- Pato, 2026-12-14: one point for each thing a place sells, nothing else.
--
--   1. public.place_payment_points(p_small, p_big, p_bids): the count, pure.
--      TypeScript twin: paymentPoints (_shared/discovery/pipeline-signals.ts).
--   2. catalog_rank_lanes and map_rank_lanes, rebuilt from their live text:
--        · offer_points = place_payment_points(Small on sale, Big on sale,
--          Bids on). A voucher is on sale while Prepayments is on, Mesita has
--          not switched the place's vouchers off, and its switch is on (the
--          rule place_vouchers_on had). Bids are on while the launch flag
--          (app_config.feature_flags.bids) is true, the place's Bids switch is
--          on and it has a live Stripe account that charges.
--        · The points are only read when a lane's Payments exponent is above
--          0. Home and the Map send 0 (offersOpen), so their order and their
--          cost do not change.
--        · Payments = power(1 + points, exponent): a place that sells nothing
--          reads 1 instead of scoring 0.
--      Same signatures, same grants (create or replace keeps the ACL).
--   3. place_vouchers_on stays: nothing here reads it any more, and a later
--      PR drops it once this deploy is live (contract-drops).
--
-- The Buy Credits and Pay Bill lists are ordered in the Edge Function
-- (consumer-pay-places-list, paymentLaneScore); their lane rows hold only
-- `batch` on the stored config, so the new starting values are the code's
-- defaults and no stored row changes here.
--
-- Idempotent. The only table written is app_config (the second half below:
-- each Home and Map lane's Google Stars exponent becomes 2).

create or replace function public.place_payment_points(
  p_small boolean,
  p_big boolean,
  p_bids boolean)
returns integer
language sql
immutable
set search_path = ''
as $function$
  select (case when coalesce(p_small, false) then 1 else 0 end
          + case when coalesce(p_big, false) then 1 else 0 end
          + case when coalesce(p_bids, false) then 1 else 0 end);
$function$;

revoke all on function public.place_payment_points(boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.place_payment_points(boolean, boolean, boolean) to service_role;
comment on function public.place_payment_points(boolean, boolean, boolean) is
  'MESITA-6911: payment points, 0 to 3: one each for the Small voucher on sale, the Big voucher on sale and Bids on. The caller decides what on means. Read by catalog_rank_lanes and map_rank_lanes (offer_points). Pure: reads no table. Service role only.';

do $rank$
declare
  f regprocedure;
  v_def text;
  v_old_points constant text :=
'           coalesce((
             select case when coalesce(ps.prepayments, false) then
                      public.place_vouchers_on(ps.admin_vouchers_off,
                                               ps.voucher_200, ps.voucher_1000, ps.voucher_5000)
                    else 0 end::double precision
               from public.place_settings ps
              where ps.place_id = p.id
           ), 0) as offer_points,';
  v_new_points constant text :=
'           case
             when greatest(coalesce(v_organic_offers_exp, 0), coalesce(v_ad_offers_exp, 0)) > 0 then
               coalesce((
                 select public.place_payment_points(
                          coalesce(ps.prepayments, false) and not coalesce(ps.admin_vouchers_off, false)
                            and coalesce(ps.voucher_200, false),
                          coalesce(ps.prepayments, false) and not coalesce(ps.admin_vouchers_off, false)
                            and coalesce(ps.voucher_5000, false),
                          coalesce(ps.bids, false)
                            and coalesce((select (c.feature_flags -> ''bids'') = ''true''::jsonb
                                            from public.app_config c where c.id = 1), false)
                            and exists (select 1 from public.place_payment_accounts a
                                         where a.place_id = p.id and a.charges_enabled and a.livemode)
                        )::double precision
                   from public.place_settings ps
                  where ps.place_id = p.id
               ), 0)
             else 0
           end as offer_points,';
  v_olds constant text[] := array[
'                when x.offer_points <= 0 then 0
                else power(x.offer_points, v_organic_offers_exp)',
'                when x.offer_points <= 0 then 0
                else power(x.offer_points, v_ad_offers_exp)'];
  v_news constant text[] := array[
'                else power(1 + x.offer_points, v_organic_offers_exp)',
'                else power(1 + x.offer_points, v_ad_offers_exp)'];
begin
  foreach f in array array[
    'public.catalog_rank_lanes(double precision,double precision,text[],text[],boolean,jsonb)'::regprocedure,
    'public.map_rank_lanes(double precision,double precision,double precision,double precision,double precision,double precision,double precision,text[],text[],boolean,jsonb,integer)'::regprocedure
  ] loop
    v_def := pg_get_functiondef(f);
    if position('public.place_payment_points(' in v_def) > 0 then
      continue; -- already rebuilt
    end if;
    if position(v_old_points in v_def) = 0 then
      raise exception 'MESITA-6911: % no longer counts its offer points the known way', f;
    end if;
    v_def := replace(v_def, v_old_points, v_new_points);
    for i in 1 .. array_length(v_olds, 1) loop
      if position(v_olds[i] in v_def) = 0 then
        raise exception 'MESITA-6911: % no longer scores Offers the known way (%)', f, i;
      end if;
      v_def := replace(v_def, v_olds[i], v_news[i]);
    end loop;
    -- catalog_rank_lanes' own comment names the old counter.
    v_def := replace(v_def,
      '-- MESITA-5647: the vouchers the place sells, none while Mesita
           -- switched them off (place_vouchers_on).',
      '-- MESITA-6911: payment points, 0 to 3 (Small, Big, Bids), read only
           -- when a lane''s Payments exponent is above 0.');
    if position('place_vouchers_on' in v_def) > 0 or position('power(x.offer_points' in v_def) > 0 then
      raise exception 'MESITA-6911: % still reads the old Offers arithmetic', f;
    end if;
    execute v_def;
  end loop;
end $rank$;

-- MESITA-6911, second half: stars act only inside Google (Pato, 2026-12-14:
-- "it goes nested inside Google; squared is enough, no more").
--
--   Google = ((1 − w) × stars^S × reviews + w × stars^(S − 1) × growth) ^ Google exponent
--
-- S is the lane's Google Stars exponent, the stored key `starsExp` and the
-- same p_config field (the label changed, the key did not, so no live value
-- resets). The base was stars × reviews, so the mix is multiplied by
-- stars^(S − 1); S = 1 is the old base, S = 0 leaves stars out. An absent S
-- now reads 1 (it read 0, which was "no outer Stars factor"). The separate
-- outer factor (stars ÷ 5)^S goes. A place with no stars or no reviews has
-- base 0 already, so stars^(S − 1) never meets a 0. TypeScript twin:
-- googleStarsFactor and googlePopularity (_shared/discovery/pipeline-signals.ts).
-- Every Home and Map lane's stored Google Stars exponent becomes 2 (it was
-- 12); every Google exponent stays as it is.

do $stars$
declare
  f regprocedure;
  v_def text;
  lane text;
  v_olds constant text[] := array[
'  v_organic_stars_exp double precision := coalesce((p_config #>> ''{organic,starsExp}'')::double precision, 0);',
'  v_ad_stars_exp double precision := coalesce((p_config #>> ''{ad,starsExp}'')::double precision, 0);',
'              else power((1 - p.w) * p.established + p.w * p.growth_base, v_organic_google_exp)
                   * public.discovery_foursquare_boost(p.fsq, v_organic_fsq_factor, v_organic_fsq_exp)
                   * (case
                        when v_organic_stars_exp <= 0 or p.stars_clamped is null then 1::double precision
                        else power(p.stars_clamped / 5, v_organic_stars_exp)
                      end)',
'              else power((1 - p.w) * p.established + p.w * p.growth_base, v_ad_google_exp)
                   * public.discovery_foursquare_boost(p.fsq, v_ad_fsq_factor, v_ad_fsq_exp)
                   * (case
                        when v_ad_stars_exp <= 0 or p.stars_clamped is null then 1::double precision
                        else power(p.stars_clamped / 5, v_ad_stars_exp)
                      end)'];
  v_news constant text[] := array[
'  v_organic_stars_exp double precision := coalesce((p_config #>> ''{organic,starsExp}'')::double precision, 1);',
'  v_ad_stars_exp double precision := coalesce((p_config #>> ''{ad,starsExp}'')::double precision, 1);',
'              else power(((1 - p.w) * p.established + p.w * p.growth_base)
                           * power(p.stars_clamped, v_organic_stars_exp - 1), v_organic_google_exp)
                   * public.discovery_foursquare_boost(p.fsq, v_organic_fsq_factor, v_organic_fsq_exp)',
'              else power(((1 - p.w) * p.established + p.w * p.growth_base)
                           * power(p.stars_clamped, v_ad_stars_exp - 1), v_ad_google_exp)
                   * public.discovery_foursquare_boost(p.fsq, v_ad_fsq_factor, v_ad_fsq_exp)'];
begin
  foreach f in array array[
    'public.catalog_rank_lanes(double precision,double precision,text[],text[],boolean,jsonb)'::regprocedure,
    'public.map_rank_lanes(double precision,double precision,double precision,double precision,double precision,double precision,double precision,text[],text[],boolean,jsonb,integer)'::regprocedure
  ] loop
    v_def := pg_get_functiondef(f);
    if position('power(p.stars_clamped, v_organic_stars_exp - 1)' in v_def) > 0 then
      continue; -- already rebuilt
    end if;
    for i in 1 .. array_length(v_olds, 1) loop
      if position(v_olds[i] in v_def) = 0 then
        raise exception 'MESITA-6911: % no longer scores Stars the known way (%)', f, i;
      end if;
      v_def := replace(v_def, v_olds[i], v_news[i]);
    end loop;
    if position('p.stars_clamped / 5' in v_def) > 0 then
      raise exception 'MESITA-6911: % still has the outer Stars factor', f;
    end if;
    execute v_def;
  end loop;

  -- Every Home and Map lane: Google Stars exponent 2. The payment lanes do
  -- not read it, so their rows stay as they are.
  for lane in
    select k from public.app_config c,
           jsonb_object_keys(coalesce(c.discovery_config #> '{params,recipes}', '{}'::jsonb)) as k
     where c.id = 1 and k not in ('pay', 'credits')
       and jsonb_typeof(c.discovery_config #> array['params', 'recipes', k]) = 'object'
  loop
    update public.app_config
       set discovery_config = jsonb_set(discovery_config, array['params', 'recipes', lane, 'starsExp'], '2'::jsonb)
     where id = 1;
  end loop;
end $stars$;
