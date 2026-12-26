-- MESITA-7999 measurement draft.
create or replace function public.discovery_lane_scores(
  p_families text[], p_known_families text[], p_require_active boolean, p_config jsonb,
  p_south double precision default null, p_north double precision default null,
  p_west double precision default null, p_east double precision default null)
 returns table(
  id uuid, lat double precision, lng double precision, tier integer, known boolean,
  factor double precision, offer_points double precision, avail double precision,
  pop_organic double precision, pop_ad double precision)
 language plpgsql
 stable
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  v_organic_google_exp double precision := (p_config #>> '{organic,googleExp}')::double precision;
  v_organic_stars_exp double precision := coalesce((p_config #>> '{organic,starsExp}')::double precision, 1);
  v_organic_fsq_factor double precision := coalesce((p_config #>> '{organic,foursquareFactor}')::double precision, 1);
  v_organic_fsq_exp double precision := coalesce((p_config #>> '{organic,foursquareExponent}')::double precision, 20);
  v_organic_commerce_factor double precision := coalesce((p_config #>> '{organic,commerceFactor}')::double precision, 0);
  v_organic_timing_exp double precision := coalesce((p_config #>> '{organic,timingExp}')::double precision, 0);
  v_ad_google_exp double precision := (p_config #>> '{ad,googleExp}')::double precision;
  v_ad_stars_exp double precision := coalesce((p_config #>> '{ad,starsExp}')::double precision, 1);
  v_ad_fsq_factor double precision := coalesce((p_config #>> '{ad,foursquareFactor}')::double precision, 1);
  v_ad_fsq_exp double precision := coalesce((p_config #>> '{ad,foursquareExponent}')::double precision, 20);
  v_ad_commerce_factor double precision := coalesce((p_config #>> '{ad,commerceFactor}')::double precision, 0);
  v_ad_timing_exp double precision := coalesce((p_config #>> '{ad,timingExp}')::double precision, 0);
  v_premier_1 double precision := (p_config ->> 'premier1')::double precision;
  v_premier_2 double precision := (p_config ->> 'premier2')::double precision;
begin
  return query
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
           -- MESITA-7373: commerce points, 0 to 4 (Pay Bill, Small, Big, Bids),
           -- read only when a lane's Commerce exponent is above 0.
           case
             when greatest(coalesce(v_organic_commerce_factor, 0), coalesce(v_ad_commerce_factor, 0)) > 0 then
               coalesce((
                 select public.place_commerce_points(
                          not coalesce(ps.admin_pay_off, false)
                            and exists (select 1 from public.place_credit_lines l
                                          join public.commerce_accounts ca on ca.id = l.commerce_account_id
                                         where l.place_id = p.id and ca.status = 'open' and l.livemode
                                           and l.status = 'approved' and l.accepted_at is not null),
                          coalesce(ps.prepayments, false) and not coalesce(ps.admin_vouchers_off, false)
                            and coalesce(ps.voucher_200, false),
                          coalesce(ps.prepayments, false) and not coalesce(ps.admin_vouchers_off, false)
                            and coalesce(ps.voucher_5000, false),
                          coalesce(ps.bids, false)
                            and coalesce((select (c.feature_flags -> 'bids') = 'true'::jsonb
                                            from public.app_config c where c.id = 1), false)
                            and exists (select 1 from public.place_payment_accounts a
                                         where a.place_id = p.id and a.charges_enabled and a.livemode)
                        )::double precision
                   from public.place_settings ps
                  where ps.place_id = p.id
               ), 0)
             else 0
           end as offer_points,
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
       and (coalesce(cardinality(p_families), 0) = 0 or public.place_family_keys(p.family_keys) && p_families)
       -- The Map's box (null = none): places_lat_lng_idx serves it.
       and (p_south is null
            or (p.lat is not null and p.lng is not null
                and p.lat between p_south and p_north
                and (case when p_west <= p_east then p.lng between p_west and p_east
                          else p.lng >= p_west or p.lng <= p_east end)))
  ),
  parts as (
    select g.*,
           g.family_keys && coalesce(p_known_families, '{}'::text[]) as known,
           (case g.tier when 2 then v_premier_2 when 1 then v_premier_1 else 1 end)::double precision as factor,
           public.discovery_growth_weight(gr.elapsed_days, (select cap from cap), gr.kind) as w,
           case
             when g.stars is null or g.reviews is null or g.reviews <= 0 then 0::double precision
             else greatest(0::double precision, g.stars) * g.reviews
           end as established,
           coalesce(gr.growth_base, 0::double precision) as growth_base,
           case
             when g.stars is null then null::double precision
             else least(5::double precision, greatest(0::double precision, g.stars))
           end as stars_clamped
      from gated g
      left join growth gr on gr.place_id = g.id
  )
  select p.id, p.lat, p.lng, p.tier::integer, p.known, p.factor, p.offer_points::double precision, p.avail::double precision,
         ((case
             when v_organic_google_exp = 0 then 1::double precision
             when p.established <= 0 then 0::double precision
             else power(((1 - p.w) * p.established + p.w * p.growth_base)
                          * power(p.stars_clamped, v_organic_stars_exp - 1), v_organic_google_exp)
           end)
           * public.discovery_foursquare_boost(p.fsq, v_organic_fsq_factor, v_organic_fsq_exp)) as pop_organic,
         ((case
             when v_ad_google_exp = 0 then 1::double precision
             when p.established <= 0 then 0::double precision
             else power(((1 - p.w) * p.established + p.w * p.growth_base)
                          * power(p.stars_clamped, v_ad_stars_exp - 1), v_ad_google_exp)
           end)
           * public.discovery_foursquare_boost(p.fsq, v_ad_fsq_factor, v_ad_fsq_exp)) as pop_ad
    from parts p;
end;
$function$;

revoke all on function public.discovery_lane_scores(text[], text[], boolean, jsonb, double precision, double precision, double precision, double precision) from public, anon, authenticated;
grant execute on function public.discovery_lane_scores(text[], text[], boolean, jsonb, double precision, double precision, double precision, double precision) to service_role;

CREATE OR REPLACE FUNCTION public.catalog_rank_lanes(p_lat double precision, p_lng double precision, p_families text[], p_known_families text[], p_require_active boolean, p_config jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_organic_half_km double precision := (p_config #>> '{organic,halfKm}')::double precision;
  v_organic_distance_exp double precision := (p_config #>> '{organic,distanceExp}')::double precision;
  v_organic_premier_exp double precision := (p_config #>> '{organic,premierExp}')::double precision;
  v_organic_commerce_factor double precision := coalesce((p_config #>> '{organic,commerceFactor}')::double precision, 0);
  v_organic_timing_exp double precision := coalesce((p_config #>> '{organic,timingExp}')::double precision, 0);
  v_ad_half_km double precision := (p_config #>> '{ad,halfKm}')::double precision;
  v_ad_distance_exp double precision := (p_config #>> '{ad,distanceExp}')::double precision;
  v_ad_premier_exp double precision := (p_config #>> '{ad,premierExp}')::double precision;
  v_ad_commerce_factor double precision := coalesce((p_config #>> '{ad,commerceFactor}')::double precision, 0);
  v_ad_timing_exp double precision := coalesce((p_config #>> '{ad,timingExp}')::double precision, 0);
begin
  return (

  with gated as (
    select * from public.discovery_lane_scores(p_families, p_known_families, p_require_active, p_config)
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
           end as km
      from gated g
     where g.known
  ),
  scored as (
    select m.*,
           (case
              when p_lat is null or p_lng is null then 1
              when v_organic_distance_exp = 0 then 1
              when m.km is null then 0
              when m.km <= 0 then 1
              when v_organic_half_km is null or v_organic_half_km <= 0 then 0
              else 1 / (1 + power(m.km / v_organic_half_km, v_organic_distance_exp))
            end) as prox_organic,
           (case
              when p_lat is null or p_lng is null then 1
              when v_ad_distance_exp = 0 then 1
              when m.km is null then 0
              when m.km <= 0 then 1
              when v_ad_half_km is null or v_ad_half_km <= 0 then 0
              else 1 / (1 + power(m.km / v_ad_half_km, v_ad_distance_exp))
            end) as prox_ad
      from measured m
  ),
  organic as (
    select x.id,
           x.km,
           x.prox_organic * x.pop_organic * power(x.factor, coalesce(v_organic_premier_exp, 0))
           * (case
                when coalesce(v_organic_commerce_factor, 0) <= 0 then 1
                else 1 + v_organic_commerce_factor * x.offer_points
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
                when coalesce(v_ad_commerce_factor, 0) <= 0 then 1
                else 1 + v_ad_commerce_factor * x.offer_points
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

CREATE OR REPLACE FUNCTION public.map_rank_lanes(p_lat double precision, p_lng double precision, p_radius_km double precision, p_south double precision, p_north double precision, p_west double precision, p_east double precision, p_families text[], p_known_families text[], p_require_active boolean, p_config jsonb, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_organic_half_km double precision := (p_config #>> '{organic,halfKm}')::double precision;
  v_organic_distance_exp double precision := (p_config #>> '{organic,distanceExp}')::double precision;
  v_organic_premier_exp double precision := (p_config #>> '{organic,premierExp}')::double precision;
  v_organic_commerce_factor double precision := coalesce((p_config #>> '{organic,commerceFactor}')::double precision, 0);
  v_organic_timing_exp double precision := coalesce((p_config #>> '{organic,timingExp}')::double precision, 0);
  v_ad_half_km double precision := (p_config #>> '{ad,halfKm}')::double precision;
  v_ad_distance_exp double precision := (p_config #>> '{ad,distanceExp}')::double precision;
  v_ad_premier_exp double precision := (p_config #>> '{ad,premierExp}')::double precision;
  v_ad_commerce_factor double precision := coalesce((p_config #>> '{ad,commerceFactor}')::double precision, 0);
  v_ad_timing_exp double precision := coalesce((p_config #>> '{ad,timingExp}')::double precision, 0);
  v_limit integer := greatest(coalesce(p_limit, 0), 0);
begin
  if p_lat is null or p_lng is null or p_radius_km is null
     or p_south is null or p_north is null or p_west is null or p_east is null then
    raise exception 'map_rank_lanes: the cross, the radius and the box are required' using errcode = '22023';
  end if;

  return (

  with gated as (
    select * from public.discovery_lane_scores(p_families, p_known_families, p_require_active, p_config, p_south, p_north, p_west, p_east)
  ),
  scored as (
    select g.*,
           2 * 6371 * asin(least(1, sqrt(
             power(sin(radians(g.lat - p_lat) / 2), 2) +
             cos(radians(p_lat)) * cos(radians(g.lat)) *
             power(sin(radians(g.lng - p_lng) / 2), 2)
           ))) as km
      from gated g
     where g.known
       -- The Radius gate: the box's corners are out.
       and 2 * 6371 * asin(least(1, sqrt(
             power(sin(radians(g.lat - p_lat) / 2), 2) +
             cos(radians(p_lat)) * cos(radians(g.lat)) *
             power(sin(radians(g.lng - p_lng) / 2), 2)
           ))) <= p_radius_km
  ),
  organic as (
    select x.id,
           (case
              when coalesce(v_organic_distance_exp, 0) <= 0 or coalesce(v_organic_half_km, 0) <= 0 then 1
              else 1 / (1 + power(x.km / v_organic_half_km, v_organic_distance_exp))
            end) * x.pop_organic * power(x.factor, coalesce(v_organic_premier_exp, 0))
           * (case
                when coalesce(v_organic_commerce_factor, 0) <= 0 then 1
                else 1 + v_organic_commerce_factor * x.offer_points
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
           (case
              when coalesce(v_ad_distance_exp, 0) <= 0 or coalesce(v_ad_half_km, 0) <= 0 then 1
              else 1 / (1 + power(x.km / v_ad_half_km, v_ad_distance_exp))
            end) * x.pop_ad * power(x.factor, coalesce(v_ad_premier_exp, 0))
           * (case
                when coalesce(v_ad_commerce_factor, 0) <= 0 then 1
                else 1 + v_ad_commerce_factor * x.offer_points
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
