-- MESITA-5150: every place in the Inorganic lanes; plan factors 1 · 2 · 3;
-- every Inorganic row's Premier exponent 2.
--
-- Pato, 2026-11-28: "non-premier items can also appear in the inorganic
-- feed. the only difference is that is less likely" · "leave it 1 2 and 3
-- and tune that with the exponent" · "ship squared".
--
-- 1. catalog_rank_lanes: the Inorganic lane ranks every gated place, not only
--    Pro and Max (the `where x.tier in (1, 2)` is gone). It answers
--    `inorganic` (every place, in the lane's order) and keeps `premier` (the
--    Pro and Max ids among them, same order): the ones that wear "Ad". An Edge
--    Function from before this reads `premier` alone and ranks as it did.
--    The plan factors still arrive as p_premier_1 / p_premier_2; the Edge
--    Functions now send PREMIER_FACTOR, fixed at 2 and 3.
-- 2. discovery_config: params.mix.proFactor and maxFactor are dropped (no
--    reader); the five Inorganic rows' premierExp become 2 (1 · 4 · 9).
--    Pay and Prepay keep theirs.
--
-- Body: 20261128230000's catalog_rank_lanes with the two edits above.

-- ── 1. The rank ─────────────────────────────────────────────────────────────
create or replace function public.catalog_rank_lanes(
  p_lat double precision,
  p_lng double precision,
  p_organic_half_km double precision,
  p_organic_distance_exp double precision,
  p_organic_stars_exp double precision,
  p_organic_google_exp double precision,
  p_organic_premier_exp double precision,
  p_ad_half_km double precision,
  p_ad_distance_exp double precision,
  p_ad_stars_exp double precision,
  p_ad_google_exp double precision,
  p_ad_premier_exp double precision,
  p_premier_1 double precision,
  p_premier_2 double precision,
  p_families text[],
  p_known_families text[],
  p_require_active boolean,
  p_organic_fsq_factor double precision default 1,
  p_organic_fsq_exp double precision default 20,
  p_ad_fsq_factor double precision default 1,
  p_ad_fsq_exp double precision default 20,
  p_organic_offers_exp double precision default 0,
  p_ad_offers_exp double precision default 0
)
 returns jsonb
 language sql
 stable
 security invoker
 set search_path to 'public'
as $function$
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
  pkg as (
    select coalesce(d.small_bonus_bps, 1000) as small_bps,
           coalesce(d.medium_bonus_bps, 1500) as medium_bps,
           coalesce(d.big_bonus_bps, 5000) as big_bps,
           coalesce(d.welcome_bonus_bps, 5000) as welcome_bps,
           coalesce(d.returning_bps, 500) as cashback_bps
      from (select 1) one
      left join public.cashback_defaults d on d.id
  ),
  gated as (
    select p.id,
           p.lat::double precision as lat,
           p.lng::double precision as lng,
           p.google_stars_overall::double precision as stars,
           p.google_review_count::double precision as reviews,
           coalesce(p.boost_tier, 0) as tier,
           coalesce(p.family_keys, '{}'::text[]) as family_keys,
           p.foursquare_popularity::double precision as fsq,
           coalesce((
             select (
               case when coalesce(ps.prepayments, false) and coalesce(ps.voucher_200, false) then k.small_bps else 0 end
               + case when coalesce(ps.prepayments, false) and coalesce(ps.voucher_1000, false) then k.medium_bps else 0 end
               + case when coalesce(ps.prepayments, false) and coalesce(ps.voucher_5000, false) then k.big_bps else 0 end
               + case when coalesce(ps.prepayments, false) and coalesce(ps.voucher_welcome, false) then k.welcome_bps else 0 end
               + case when coalesce(ps.loyalty_cards, false) then k.cashback_bps else 0 end
             )::double precision / 100
               from public.place_payment_settings ps
               cross join pkg k
              where ps.place_id = p.id
           ), 0) as offer_points
      from public.profiles p
     where p.state = 'active'
       and p.content_state = 'ready'
       and (not coalesce(p_require_active, false) or p.business_state = 'OPERATIONAL')
       and (coalesce(cardinality(p_families), 0) = 0 or p.family_keys && p_families)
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
           (case g.tier when 2 then p_premier_2 when 1 then p_premier_1 else 1 end)::double precision as factor
      from gated g
     where g.family_keys && coalesce(p_known_families, '{}'::text[])
  ),
  parts as (
    select m.*,
           (case
              when p_lat is null or p_lng is null then 1
              when m.km is null then 0
              when m.km <= 0 then 1
              when p_organic_half_km is null or p_organic_half_km <= 0 then 0
              else 1 / (1 + power(m.km / p_organic_half_km, p_organic_distance_exp))
            end) as prox_organic,
           (case
              when p_lat is null or p_lng is null then 1
              when m.km is null then 0
              when m.km <= 0 then 1
              when p_ad_half_km is null or p_ad_half_km <= 0 then 0
              else 1 / (1 + power(m.km / p_ad_half_km, p_ad_distance_exp))
            end) as prox_ad,
           public.discovery_growth_weight(gr.elapsed_days, (select cap from cap), gr.kind) as w,
           case
             when m.stars is null or m.reviews is null or m.reviews <= 0 then 0::double precision
             else greatest(0::double precision, m.stars) * m.reviews
           end as established,
           coalesce(gr.growth_base, 0::double precision) as growth_base
      from measured m
      left join growth gr on gr.place_id = m.id
  ),
  scored as (
    select p.*,
           (case
              when p.established <= 0 then 0::double precision
              else power((1 - p.w) * p.established + p.w * p.growth_base, p_organic_google_exp)
                   * public.discovery_foursquare_boost(p.fsq, p_organic_fsq_factor, p_organic_fsq_exp)
            end) as pop_organic,
           (case
              when p.established <= 0 then 0::double precision
              else power((1 - p.w) * p.established + p.w * p.growth_base, p_ad_google_exp)
                   * public.discovery_foursquare_boost(p.fsq, p_ad_fsq_factor, p_ad_fsq_exp)
            end) as pop_ad
      from parts p
  ),
  organic as (
    select x.id,
           x.km,
           x.prox_organic * x.pop_organic * power(x.factor, coalesce(p_organic_premier_exp, 0))
           * (case
                when coalesce(p_organic_offers_exp, 0) <= 0 then 1
                when x.offer_points <= 0 then 0
                else power(x.offer_points, p_organic_offers_exp)
              end) as final
      from scored x
  ),
  inorganic as (
    select x.id,
           x.km,
           x.tier,
           x.prox_ad * x.pop_ad * power(x.factor, coalesce(p_ad_premier_exp, 0))
           * (case
                when coalesce(p_ad_offers_exp, 0) <= 0 then 1
                when x.offer_points <= 0 then 0
                else power(x.offer_points, p_ad_offers_exp)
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
  );
$function$;

comment on function public.catalog_rank_lanes(
  double precision, double precision, double precision, double precision, double precision, double precision,
  double precision, double precision, double precision, double precision, double precision, double precision,
  double precision, double precision, text[], text[], boolean, double precision, double precision,
  double precision, double precision, double precision, double precision
) is
  'MESITA-5030, MESITA-5150: Premier × Google × Foursquare × Offers × Proximity. Premier is the plan factor (p_premier_1 Pro, p_premier_2 Max, 1 for no plan) ^ the row''s Premier exponent. Offers is offer points ^ Offers exponent, and 1 when the exponent is 0. A null Foursquare score is a 1× boost. Organic ranks every gated place (ids); Inorganic ranks every gated place too (inorganic, MESITA-5150), and premier is its Pro and Max ids in the same order, the ones that wear Ad. jsonb {read, ids, inorganic, premier, inorganic_total}. Service role only (consumer-web-list-catalog).';

-- ── 2. The stored config ────────────────────────────────────────────────────
update public.app_config
   set discovery_config = discovery_config #- '{params,mix,proFactor}' #- '{params,mix,maxFactor}'
 where id = 1;
-- Each Inorganic row that is stored; a missing row reads the code default (2).
update public.app_config
   set discovery_config = jsonb_set(discovery_config, '{params,recipes,catalogNearbyInorganic,premierExp}', '2'::jsonb)
 where id = 1 and discovery_config #> '{params,recipes,catalogNearbyInorganic}' is not null;
update public.app_config
   set discovery_config = jsonb_set(discovery_config, '{params,recipes,catalogPopularInorganic,premierExp}', '2'::jsonb)
 where id = 1 and discovery_config #> '{params,recipes,catalogPopularInorganic}' is not null;
update public.app_config
   set discovery_config = jsonb_set(discovery_config, '{params,recipes,catalogFamilyCloseInorganic,premierExp}', '2'::jsonb)
 where id = 1 and discovery_config #> '{params,recipes,catalogFamilyCloseInorganic}' is not null;
update public.app_config
   set discovery_config = jsonb_set(discovery_config, '{params,recipes,mapInorganic,premierExp}', '2'::jsonb)
 where id = 1 and discovery_config #> '{params,recipes,mapInorganic}' is not null;
update public.app_config
   set discovery_config = jsonb_set(discovery_config, '{params,recipes,mapFamilyInorganic,premierExp}', '2'::jsonb)
 where id = 1 and discovery_config #> '{params,recipes,mapFamilyInorganic}' is not null;
