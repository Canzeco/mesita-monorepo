-- MESITA-5510: catalog_rank_lanes reads a stars exponent per lane.
--
-- Stars counted only linearly inside stars × reviews: with live stars at
-- 4.3–4.8 and reviews at 249–8,045 (p10–p90), review count decided the order.
-- Popularity is now also × (R ÷ 5) ^ starsExp, R the confidence-adjusted
-- rating (reviews × stars + 200 × 4.6) ÷ (reviews + 200): a place with few
-- reviews is pulled toward 4.6. A missing or 0 starsExp is 1×, the old score.
-- Same math as starsMultiplier in _shared/discovery/pipeline-signals.ts.
-- p_config's lanes gain `starsExp`; signature unchanged. Body otherwise
-- copied from 20261204230000.
-- Was 20261205000000, a version 20261205000000_function_conventions also took,
-- so the integration skipped it; renamed to run.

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
           coalesce((
             select case when coalesce(ps.prepayments, false) then
                      (case when coalesce(ps.voucher_200, false) then 1 else 0 end
                       + case when coalesce(ps.voucher_1000, false) then 1 else 0 end
                       + case when coalesce(ps.voucher_5000, false) then 1 else 0 end
                       + case when coalesce(ps.voucher_welcome, false) then 1 else 0 end)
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
             when m.stars is null or m.reviews is null then null::double precision
             else (greatest(0::double precision, m.reviews) * least(5::double precision, greatest(0::double precision, m.stars))
                   + 200 * 4.6) / (greatest(0::double precision, m.reviews) + 200)
           end as adj_stars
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
                        when v_organic_stars_exp <= 0 or p.adj_stars is null then 1::double precision
                        else power(p.adj_stars / 5, v_organic_stars_exp)
                      end)
            end) as pop_organic,
           (case
              when p.established <= 0 then 0::double precision
              else power((1 - p.w) * p.established + p.w * p.growth_base, v_ad_google_exp)
                   * public.discovery_foursquare_boost(p.fsq, v_ad_fsq_factor, v_ad_fsq_exp)
                   * (case
                        when v_ad_stars_exp <= 0 or p.adj_stars is null then 1::double precision
                        else power(p.adj_stars / 5, v_ad_stars_exp)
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
