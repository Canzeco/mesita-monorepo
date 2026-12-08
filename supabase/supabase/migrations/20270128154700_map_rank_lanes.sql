-- MESITA-6206: the Map ranks its box in SQL.
--
-- map_rank_lanes is catalog_rank_lanes' bbox variant. Until now every Map move
-- walked up to 10,000 rows of scoring columns (hours JSON included) through
-- PostgREST, a page of 1,000 at a time, and ranked them in the Edge Function.
-- This function ranks the same gated places in one statement and answers only
-- what the Map keeps: each lane's first p_limit ids, the Pro and Max ids, and
-- where each of those places sits (for the Map's dots). The Edge Function then
-- reads cards for the kept ids only.
--
-- Same arithmetic as catalog_rank_lanes (Popularity × Premier factor ^
-- PremierExp × Offers × Timing, review growth included) with three changes:
--   1. No Proximity: on the Map distance is the screen, never the score
--      (MESITA-2909, MESITA-5162).
--   2. The box (p_south..p_north, p_west..p_east, west > east wraps the
--      antimeridian) and the Radius gate (km from the cross <= p_radius_km)
--      decide who is in; a place with no coordinates is out.
--   3. Ties break on id alone (the Map's tie, area-score.ts), not distance.
--
-- Additive and idempotent: catalog_rank_lanes is unchanged. Reads
-- places.premier_tier (MESITA-6215 step 1). Rollback: drop the function.

create or replace function public.map_rank_lanes(
  p_lat double precision,
  p_lng double precision,
  p_radius_km double precision,
  p_south double precision,
  p_north double precision,
  p_west double precision,
  p_east double precision,
  p_families text[],
  p_known_families text[],
  p_require_active boolean,
  p_config jsonb,
  p_limit integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_organic_google_exp double precision := (p_config #>> '{organic,googleExp}')::double precision;
  v_organic_stars_exp double precision := coalesce((p_config #>> '{organic,starsExp}')::double precision, 0);
  v_organic_premier_exp double precision := (p_config #>> '{organic,premierExp}')::double precision;
  v_organic_fsq_factor double precision := coalesce((p_config #>> '{organic,foursquareFactor}')::double precision, 1);
  v_organic_fsq_exp double precision := coalesce((p_config #>> '{organic,foursquareExponent}')::double precision, 20);
  v_organic_offers_exp double precision := coalesce((p_config #>> '{organic,offersExp}')::double precision, 0);
  v_organic_timing_exp double precision := coalesce((p_config #>> '{organic,timingExp}')::double precision, 0);
  v_ad_google_exp double precision := (p_config #>> '{ad,googleExp}')::double precision;
  v_ad_stars_exp double precision := coalesce((p_config #>> '{ad,starsExp}')::double precision, 0);
  v_ad_premier_exp double precision := (p_config #>> '{ad,premierExp}')::double precision;
  v_ad_fsq_factor double precision := coalesce((p_config #>> '{ad,foursquareFactor}')::double precision, 1);
  v_ad_fsq_exp double precision := coalesce((p_config #>> '{ad,foursquareExponent}')::double precision, 20);
  v_ad_offers_exp double precision := coalesce((p_config #>> '{ad,offersExp}')::double precision, 0);
  v_ad_timing_exp double precision := coalesce((p_config #>> '{ad,timingExp}')::double precision, 0);
  v_premier_1 double precision := (p_config ->> 'premier1')::double precision;
  v_premier_2 double precision := (p_config ->> 'premier2')::double precision;
  v_limit integer := greatest(coalesce(p_limit, 0), 0);
begin
  if p_lat is null or p_lng is null or p_radius_km is null
     or p_south is null or p_north is null or p_west is null or p_east is null then
    raise exception 'map_rank_lanes: the cross, the radius and the box are required' using errcode = '22023';
  end if;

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
           coalesce(p.premier_tier, 0) as tier,
           public.place_family_keys(p.family_keys) as family_keys,
           pfs.foursquare_popularity::double precision as fsq,
           coalesce((
             select case when coalesce(ps.prepayments, false) then
                      public.place_vouchers_on(ps.admin_vouchers_off, ps.voucher_welcome,
                                               ps.voucher_200, ps.voucher_1000, ps.voucher_5000)
                    else 0 end::double precision
               from public.place_settings ps
              where ps.place_id = p.id
           ), 0) as offer_points,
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
       and (coalesce(cardinality(p_families), 0) = 0 or public.place_family_keys(p.family_keys) && p_families)
       -- The box: places_lat_lng_idx serves it.
       and p.lat is not null and p.lng is not null
       and p.lat between p_south and p_north
       and (case when p_west <= p_east then p.lng between p_west and p_east
                 else p.lng >= p_west or p.lng <= p_east end)
  ),
  measured as (
    select g.*,
           (case g.tier when 2 then v_premier_2 when 1 then v_premier_1 else 1 end)::double precision as factor
      from gated g
     where g.family_keys && coalesce(p_known_families, '{}'::text[])
       -- The Radius gate: the box's corners are out.
       and 2 * 6371 * asin(least(1, sqrt(
             power(sin(radians(g.lat - p_lat) / 2), 2) +
             cos(radians(p_lat)) * cos(radians(g.lat)) *
             power(sin(radians(g.lng - p_lng) / 2), 2)
           ))) <= p_radius_km
  ),
  parts as (
    select m.*,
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
           x.pop_organic * power(x.factor, coalesce(v_organic_premier_exp, 0))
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
           x.tier,
           x.pop_ad * power(x.factor, coalesce(v_ad_premier_exp, 0))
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
  ),
  organic_ranked as (
    select o.id, row_number() over (order by o.final desc nulls last, o.id::text collate "C" asc) as n
      from organic o
  ),
  inorganic_ranked as (
    select i.id, i.tier, row_number() over (order by i.final desc nulls last, i.id::text collate "C" asc) as n
      from inorganic i
  ),
  kept as (
    select id from organic_ranked where n <= v_limit
    union
    select id from inorganic_ranked where n <= v_limit
  )
  select jsonb_build_object(
    'read', (select count(*) from gated),
    'ranked', (select count(*) from organic_ranked),
    'ids', coalesce(
      (select jsonb_agg(o.id order by o.n) from organic_ranked o where o.n <= v_limit),
      '[]'::jsonb),
    'inorganic', coalesce(
      (select jsonb_agg(i.id order by i.n) from inorganic_ranked i where i.n <= v_limit),
      '[]'::jsonb),
    'premier', coalesce(
      (select jsonb_agg(i.id order by i.n)
         from inorganic_ranked i
         join kept k on k.id = i.id
        where i.tier in (1, 2)),
      '[]'::jsonb),
    'points', coalesce(
      (select jsonb_object_agg(s.id, jsonb_build_array(s.lat, s.lng))
         from scored s
         join kept k on k.id = s.id),
      '{}'::jsonb)
  )
  );
end;
$function$;

comment on function public.map_rank_lanes(double precision, double precision, double precision,
  double precision, double precision, double precision, double precision, text[], text[], boolean, jsonb, integer) is
  'The Map''s rank (MESITA-6206): catalog_rank_lanes'' bbox variant, no Proximity, the Radius gate, ties by id. Answers each lane''s first p_limit ids, their Pro and Max ids and where each kept place sits.';

revoke all on function public.map_rank_lanes(double precision, double precision, double precision,
  double precision, double precision, double precision, double precision, text[], text[], boolean, jsonb, integer)
  from public, anon, authenticated;
grant execute on function public.map_rank_lanes(double precision, double precision, double precision,
  double precision, double precision, double precision, double precision, text[], text[], boolean, jsonb, integer)
  to service_role;
