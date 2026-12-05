-- MESITA-5647 (Genesis D, Offers; follow-up of MESITA-5557): a place Mesita
-- switched off earns no voucher ranking points and does not read as selling
-- credits.
--
-- place_settings.admin_vouchers_off (20261215000000) stops every voucher
-- sale, but two SQL readers still counted the owner's voucher switches
-- alone:
--
--   catalog_rank_lanes        offer_points (the Offers factor of both lanes)
--   place_credit_limit_tier   credits_on
--
-- 1. place_vouchers_on is the one expression both read: how many of the
--    four voucher switches are on, 0 while Mesita's switch is set.
-- 2. catalog_rank_lanes: offer_points counts through it. Body otherwise
--    copied from 20261205230000.
-- 3. place_credit_limit_tier: credits_on is false while Mesita's switch is
--    set, whatever the owner's switches say (Cashback's loyalty_cards
--    included). Body otherwise copied from 20261203080000.
--
-- Both are reads of the row as it is now, so clearing the switch restores
-- them with no other write. Additive and safe on live data: no table or
-- column changes, `create or replace` keeps each function's grants, and no
-- place has the switch set today, so every live read answers as before.

-- ━━━ 1 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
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
              else (case when coalesce(p_welcome, false) then 1 else 0 end
                    + case when coalesce(p_200, false) then 1 else 0 end
                    + case when coalesce(p_1000, false) then 1 else 0 end
                    + case when coalesce(p_5000, false) then 1 else 0 end)
         end;
$function$;

revoke all on function public.place_vouchers_on(boolean, boolean, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.place_vouchers_on(boolean, boolean, boolean, boolean, boolean) to service_role;
comment on function public.place_vouchers_on(boolean, boolean, boolean, boolean, boolean) is
  'MESITA-5647: how many of a place''s four voucher switches are on (welcome, 200, 1000, 5000), 0 while Mesita switched its vouchers off (place_settings.admin_vouchers_off). The one expression catalog_rank_lanes (offer_points) and place_credit_limit_tier (credits_on) read. Pure: reads no table. Service role only.';

-- ━━━ 2 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
create or replace function public.catalog_rank_lanes(
  p_lat double precision,
  p_lng double precision,
  p_families text[],
  p_known_families text[],
  p_require_active boolean,
  p_config jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  v_organic_half_km double precision := (p_config #>> '{organic,halfKm}')::double precision;
  v_organic_distance_exp double precision := (p_config #>> '{organic,distanceExp}')::double precision;
  v_organic_google_exp double precision := (p_config #>> '{organic,googleExp}')::double precision;
  v_organic_stars_exp double precision := coalesce((p_config #>> '{organic,starsExp}')::double precision, 0);
  v_organic_premier_exp double precision := (p_config #>> '{organic,premierExp}')::double precision;
  v_organic_fsq_factor double precision := coalesce((p_config #>> '{organic,foursquareFactor}')::double precision, 1);
  v_organic_fsq_exp double precision := coalesce((p_config #>> '{organic,foursquareExponent}')::double precision, 20);
  v_organic_offers_exp double precision := coalesce((p_config #>> '{organic,offersExp}')::double precision, 0);
  v_organic_timing_exp double precision := coalesce((p_config #>> '{organic,timingExp}')::double precision, 0);
  v_ad_half_km double precision := (p_config #>> '{ad,halfKm}')::double precision;
  v_ad_distance_exp double precision := (p_config #>> '{ad,distanceExp}')::double precision;
  v_ad_google_exp double precision := (p_config #>> '{ad,googleExp}')::double precision;
  v_ad_stars_exp double precision := coalesce((p_config #>> '{ad,starsExp}')::double precision, 0);
  v_ad_premier_exp double precision := (p_config #>> '{ad,premierExp}')::double precision;
  v_ad_fsq_factor double precision := coalesce((p_config #>> '{ad,foursquareFactor}')::double precision, 1);
  v_ad_fsq_exp double precision := coalesce((p_config #>> '{ad,foursquareExponent}')::double precision, 20);
  v_ad_offers_exp double precision := coalesce((p_config #>> '{ad,offersExp}')::double precision, 0);
  v_ad_timing_exp double precision := coalesce((p_config #>> '{ad,timingExp}')::double precision, 0);
  v_premier_1 double precision := (p_config ->> 'premier1')::double precision;
  v_premier_2 double precision := (p_config ->> 'premier2')::double precision;
begin
  return (

  with growth as (
    select * from public.discovery_growth_bases(coalesce(p_require_active, false), p_known_families)
  ),
  cap as (
    select coalesce((
      select case
               when (c.discovery_config #>> '{params,mix,growthWeightCap}') ~ '^[0-9]+(\.[0-9]+)?$'
                 then least(0.8::double precision, greatest(0::double precision,
                        (c.discovery_config #>> '{params,mix,growthWeightCap}')::double precision))
               else 0.5::double precision
             end
        from public.app_config c
       where c.id = 1
    ), 0.5::double precision) as cap
  ),
  gated as (
    select p.id,
           p.lat::double precision as lat,
           p.lng::double precision as lng,
           pgo.google_stars_overall::double precision as stars,
           pgo.google_review_count::double precision as reviews,
           coalesce(p.boost_tier, 0) as tier,
           public.place_family_keys(p.family_keys, null::jsonb, null::text) as family_keys,
           pfs.foursquare_popularity::double precision as fsq,
           -- MESITA-5647: the vouchers the place sells, none while Mesita
           -- switched them off (place_vouchers_on, shared with
           -- place_credit_limit_tier).
           coalesce((
             select case when coalesce(ps.prepayments, false) then
                      public.place_vouchers_on(ps.admin_vouchers_off, ps.voucher_welcome,
                                               ps.voucher_200, ps.voucher_1000, ps.voucher_5000)
                    else 0 end::double precision
               from public.place_settings ps
              where ps.place_id = p.id
           ), 0) as offer_points,
           -- Timing (MESITA-5421): Rush now, six periods from this hour, read
           -- only when a lane's exponent is above 0. Null = no hours = closed (MESITA-5318).
           case
             when greatest(coalesce(v_organic_timing_exp, 0), coalesce(v_ad_timing_exp, 0)) > 0
               then public.discovery_availability(p.hours, p.timezone, p.lng::double precision, now(), pen.visiting_weights)
           end as avail
      from public.places p
      join public.place_google pgo on pgo.place_id = p.id
      join public.place_foursquare pfs on pfs.place_id = p.id
      join public.place_enrichment pen on pen.place_id = p.id
     where p.status = 'active'
       and p.content_status = 'ready'
       and (not coalesce(p_require_active, false) or p.business_status = 'OPERATIONAL')
       and (coalesce(cardinality(p_families), 0) = 0 or public.place_family_keys(p.family_keys, null::jsonb, null::text) && p_families)
  ),
  measured as (
    select g.*,
           case
             when p_lat is null or p_lng is null or g.lat is null or g.lng is null then null
             else 2 * 6371 * asin(least(1, sqrt(
               power(sin(radians(g.lat - p_lat) / 2), 2) +
               cos(radians(p_lat)) * cos(radians(g.lat)) *
               power(sin(radians(g.lng - p_lng) / 2), 2)
             )))
           end as km,
           (case g.tier when 2 then v_premier_2 when 1 then v_premier_1 else 1 end)::double precision as factor
      from gated g
     where g.family_keys && coalesce(p_known_families, '{}'::text[])
  ),
  parts as (
    select m.*,
           (case
              when p_lat is null or p_lng is null then 1
              when m.km is null then 0
              when m.km <= 0 then 1
              when v_organic_half_km is null or v_organic_half_km <= 0 then 0
              else 1 / (1 + power(m.km / v_organic_half_km, v_organic_distance_exp))
            end) as prox_organic,
           (case
              when p_lat is null or p_lng is null then 1
              when m.km is null then 0
              when m.km <= 0 then 1
              when v_ad_half_km is null or v_ad_half_km <= 0 then 0
              else 1 / (1 + power(m.km / v_ad_half_km, v_ad_distance_exp))
            end) as prox_ad,
           public.discovery_growth_weight(gr.elapsed_days, (select cap from cap), gr.kind) as w,
           case
             when m.stars is null or m.reviews is null or m.reviews <= 0 then 0::double precision
             else greatest(0::double precision, m.stars) * m.reviews
           end as established,
           coalesce(gr.growth_base, 0::double precision) as growth_base,
           case
             when m.stars is null then null::double precision
             else least(5::double precision, greatest(0::double precision, m.stars))
           end as stars_clamped
      from measured m
      left join growth gr on gr.place_id = m.id
  ),
  scored as (
    select p.*,
           (case
              when p.established <= 0 then 0::double precision
              else power((1 - p.w) * p.established + p.w * p.growth_base, v_organic_google_exp)
                   * public.discovery_foursquare_boost(p.fsq, v_organic_fsq_factor, v_organic_fsq_exp)
                   * (case
                        when v_organic_stars_exp <= 0 or p.stars_clamped is null then 1::double precision
                        else power(p.stars_clamped / 5, v_organic_stars_exp)
                      end)
            end) as pop_organic,
           (case
              when p.established <= 0 then 0::double precision
              else power((1 - p.w) * p.established + p.w * p.growth_base, v_ad_google_exp)
                   * public.discovery_foursquare_boost(p.fsq, v_ad_fsq_factor, v_ad_fsq_exp)
                   * (case
                        when v_ad_stars_exp <= 0 or p.stars_clamped is null then 1::double precision
                        else power(p.stars_clamped / 5, v_ad_stars_exp)
                      end)
            end) as pop_ad
      from parts p
  ),
  organic as (
    select x.id,
           x.km,
           x.prox_organic * x.pop_organic * power(x.factor, coalesce(v_organic_premier_exp, 0))
           * (case
                when coalesce(v_organic_offers_exp, 0) <= 0 then 1
                when x.offer_points <= 0 then 0
                else power(x.offer_points, v_organic_offers_exp)
              end)
           * (case
                when coalesce(v_organic_timing_exp, 0) <= 0 then 1
                else power(greatest(coalesce(x.avail, 0), 0.01), v_organic_timing_exp)
              end) as final
      from scored x
  ),
  inorganic as (
    select x.id,
           x.km,
           x.tier,
           x.prox_ad * x.pop_ad * power(x.factor, coalesce(v_ad_premier_exp, 0))
           * (case
                when coalesce(v_ad_offers_exp, 0) <= 0 then 1
                when x.offer_points <= 0 then 0
                else power(x.offer_points, v_ad_offers_exp)
              end)
           * (case
                when coalesce(v_ad_timing_exp, 0) <= 0 then 1
                else power(greatest(coalesce(x.avail, 0), 0.01), v_ad_timing_exp)
              end) as final
      from scored x
  )
  select jsonb_build_object(
    'read', (select count(*) from gated),
    'ids', coalesce(
      (select jsonb_agg(o.id order by o.final desc nulls last, o.km asc nulls last, o.id::text collate "C" asc)
         from organic o),
      '[]'::jsonb),
    'inorganic', coalesce(
      (select jsonb_agg(i.id order by i.final desc nulls last, i.km asc nulls last, i.id::text collate "C" asc)
         from inorganic i),
      '[]'::jsonb),
    'premier', coalesce(
      (select jsonb_agg(i.id order by i.final desc nulls last, i.km asc nulls last, i.id::text collate "C" asc)
         from inorganic i
        where i.tier in (1, 2)),
      '[]'::jsonb),
    'inorganic_total', (select count(*) from inorganic)
  )
  );
end;
$function$;

-- ━━━ 3 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
CREATE OR REPLACE FUNCTION public.place_credit_limit_tier(p_place_id uuid, p_livemode boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with facts as (
    select upper(p.currency) as currency,
           p.credit_limit_cents,
           d.limit_cents as default_cents,
           -- MESITA-5647: nothing reads as selling credits while Mesita
           -- switched the place's vouchers off (place_vouchers_on, shared
           -- with catalog_rank_lanes).
           (not coalesce(s.admin_vouchers_off, false)
            and (coalesce(s.loyalty_cards, false)
                 or public.place_vouchers_on(s.admin_vouchers_off, s.voucher_welcome,
                                             s.voucher_200, s.voucher_1000, s.voucher_5000) > 0)) as credits_on,
           exists (
             select 1 from public.place_payment_accounts a
              where a.place_id = p.id and a.charges_enabled
                and (p_livemode is null or a.livemode = p_livemode)
           ) as can_charge
      from public.places p
      left join public.place_settings s on s.place_id = p.id
      left join public.credit_limit_defaults d on d.currency = upper(p.currency)
     where p.id = p_place_id
  ),
  tiered as (
    select f.*,
           case
             when f.currency is distinct from 'MXN' then 'default'
             when not f.credits_on then 'none'
             when not f.can_charge then 'credits'
             else 'stripe'
           end as tier
      from facts f
  )
  select jsonb_build_object(
    'limit_cents', case t.tier
                     when 'default' then t.default_cents
                     when 'none'    then 0::bigint
                     when 'credits' then 1000000::bigint   -- MX$10,000
                     else                5000000::bigint   -- MX$50,000
                   end,
    'currency', t.currency,
    'tier', t.tier,
    'next', case t.tier
              when 'none' then jsonb_build_object(
                'step', 'credits',
                'limit_cents', case when t.can_charge then 5000000::bigint else 1000000::bigint end)
              when 'credits' then jsonb_build_object('step', 'stripe', 'limit_cents', 5000000::bigint)
              else null
            end)
    from tiered t;
$function$;
