begin;
create extension if not exists pgtap with schema public;
select plan(3);
CREATE OR REPLACE FUNCTION pg_temp.old_catalog_rank_lanes(p_lat double precision, p_lng double precision, p_families text[], p_known_families text[], p_require_active boolean, p_config jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_organic_half_km double precision := (p_config #>> '{organic,halfKm}')::double precision;
  v_organic_distance_exp double precision := (p_config #>> '{organic,distanceExp}')::double precision;
  v_organic_google_exp double precision := (p_config #>> '{organic,googleExp}')::double precision;
  v_organic_stars_exp double precision := coalesce((p_config #>> '{organic,starsExp}')::double precision, 1);
  v_organic_premier_exp double precision := (p_config #>> '{organic,premierExp}')::double precision;
  v_organic_fsq_factor double precision := coalesce((p_config #>> '{organic,foursquareFactor}')::double precision, 1);
  v_organic_fsq_exp double precision := coalesce((p_config #>> '{organic,foursquareExponent}')::double precision, 20);
  v_organic_commerce_factor double precision := coalesce((p_config #>> '{organic,commerceFactor}')::double precision, 0);
  v_organic_timing_exp double precision := coalesce((p_config #>> '{organic,timingExp}')::double precision, 0);
  v_ad_half_km double precision := (p_config #>> '{ad,halfKm}')::double precision;
  v_ad_distance_exp double precision := (p_config #>> '{ad,distanceExp}')::double precision;
  v_ad_google_exp double precision := (p_config #>> '{ad,googleExp}')::double precision;
  v_ad_stars_exp double precision := coalesce((p_config #>> '{ad,starsExp}')::double precision, 1);
  v_ad_premier_exp double precision := (p_config #>> '{ad,premierExp}')::double precision;
  v_ad_fsq_factor double precision := coalesce((p_config #>> '{ad,foursquareFactor}')::double precision, 1);
  v_ad_fsq_exp double precision := coalesce((p_config #>> '{ad,foursquareExponent}')::double precision, 20);
  v_ad_commerce_factor double precision := coalesce((p_config #>> '{ad,commerceFactor}')::double precision, 0);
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
      from parts p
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
CREATE OR REPLACE FUNCTION pg_temp.old_map_rank_lanes(p_lat double precision, p_lng double precision, p_radius_km double precision, p_south double precision, p_north double precision, p_west double precision, p_east double precision, p_families text[], p_known_families text[], p_require_active boolean, p_config jsonb, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_organic_half_km double precision := (p_config #>> '{organic,halfKm}')::double precision;
  v_organic_distance_exp double precision := (p_config #>> '{organic,distanceExp}')::double precision;
  v_organic_google_exp double precision := (p_config #>> '{organic,googleExp}')::double precision;
  v_organic_stars_exp double precision := coalesce((p_config #>> '{organic,starsExp}')::double precision, 1);
  v_organic_premier_exp double precision := (p_config #>> '{organic,premierExp}')::double precision;
  v_organic_fsq_factor double precision := coalesce((p_config #>> '{organic,foursquareFactor}')::double precision, 1);
  v_organic_fsq_exp double precision := coalesce((p_config #>> '{organic,foursquareExponent}')::double precision, 20);
  v_organic_commerce_factor double precision := coalesce((p_config #>> '{organic,commerceFactor}')::double precision, 0);
  v_organic_timing_exp double precision := coalesce((p_config #>> '{organic,timingExp}')::double precision, 0);
  v_ad_half_km double precision := (p_config #>> '{ad,halfKm}')::double precision;
  v_ad_distance_exp double precision := (p_config #>> '{ad,distanceExp}')::double precision;
  v_ad_google_exp double precision := (p_config #>> '{ad,googleExp}')::double precision;
  v_ad_stars_exp double precision := coalesce((p_config #>> '{ad,starsExp}')::double precision, 1);
  v_ad_premier_exp double precision := (p_config #>> '{ad,premierExp}')::double precision;
  v_ad_fsq_factor double precision := coalesce((p_config #>> '{ad,foursquareFactor}')::double precision, 1);
  v_ad_fsq_exp double precision := coalesce((p_config #>> '{ad,foursquareExponent}')::double precision, 20);
  v_ad_commerce_factor double precision := coalesce((p_config #>> '{ad,commerceFactor}')::double precision, 0);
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
           2 * 6371 * asin(least(1, sqrt(
             power(sin(radians(g.lat - p_lat) / 2), 2) +
             cos(radians(p_lat)) * cos(radians(g.lat)) *
             power(sin(radians(g.lng - p_lng) / 2), 2)
           ))) as km,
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
      from parts p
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

create temp table cfg(n int primary key, c jsonb);
insert into cfg
select row_number() over (), jsonb_build_object(
  'organic', jsonb_build_object('halfKm',h,'distanceExp',d,'googleExp',0.33,'starsExp',s,'premierExp',0,'timingExp',t,'commerceFactor',cf,'foursquareExponent',20),
  'ad', jsonb_build_object('halfKm',h,'distanceExp',d,'googleExp',g,'starsExp',s,'premierExp',1,'timingExp',t,'commerceFactor',cf,'foursquareExponent',10),
  'premier1',2,'premier2',3)
from (values (3,2,2,2,0,0.33),(3,0,2,0.5,0,0.33),(0.5,5,2,0,10,0.2),(0,2,1,0,0,0),(3,2,0.5,2,10,0.33)) v(h,d,s,t,cf,g);

create temp table cat_in(n int, lat float8, lng float8, fam text[], known text[], act boolean);
insert into cat_in select row_number() over (), p.lat, p.lng, f.fam, k.known, a.act
from (values (25.66,-100.31),(19.42,-99.17),(20.67,-103.38),(null,null),(0,0)) p(lat,lng),
     (values (array[]::text[]),(array['coffee']),(array['no_such_family'])) f(fam),
     (values (array['restaurants','tacos','coffee','dinner']),(array['tacos'])) k(known),
     (values (true),(false)) a(act);
create temp table map_in as
select row_number() over ()::int n, p.*, f.fam, k.known, l.lim
from (values (25.66,-100.31,5,25.61,25.71,-100.36,-100.26),(25.66,-100.31,1,25.65,25.67,-100.32,-100.30),
             (19.42,-99.17,20,19.2,19.7,-99.4,-98.9),(20.67,-103.38,50,20.2,21.2,-103.9,-102.9),
             (0,0,5,-1,1,-1,1),(25.66,180,20000,-80,80,170,-90),(25.66,-100.31,20000,-90,90,-180,180))
     p(lat,lng,r,s,n_,w,e),
     (values (array[]::text[]),(array['coffee'])) f(fam),
     (values (array['restaurants','tacos','coffee','dinner']),(array['tacos'])) k(known),
     (values (50),(0)) l(lim);

create function pg_temp.seed(p_n int) returns void language plpgsql as $f$
begin
  insert into public.places (id, slug, status, content_status, currency, name)
  select ('00000000-0000-4000-8000-79990'||lpad(i::text,7,'0'))::uuid, 'm7999-'||i, 'active','ready','MXN','P '||i from generate_series(1,p_n) i on conflict do nothing;
  update public.places p set
    family_keys = case i%4 when 0 then array['restaurants','tacos'] when 1 then array['coffee'] when 2 then array['restaurants','dinner'] else array['brunch'] end,
    lat = case when i%97=0 then null else (array[25.66,19.42,20.67])[1+i%3] + (random()-0.5)*0.4 end,
    lng = case when i%97=0 then null else (array[-100.31,-99.17,-103.38])[1+i%3] + (random()-0.5)*0.4 end,
    business_status = case when i%19=0 then 'CLOSED_TEMPORARILY' else 'OPERATIONAL' end,
    premier_tier = case when i%11=0 then 1 when i%13=0 then 2 else 0 end,
    timezone='America/Monterrey',
    hours='{"friday":[{"open":"13:00","close":"04:00"}],"monday":[{"open":"13:00","close":"03:00"}],"sunday":[{"open":"13:00","close":"03:00"}],"tuesday":[{"open":"00:00","close":"23:50"}],"saturday":[{"open":"13:00","close":"04:00"}],"thursday":[{"open":"08:00","close":"23:30"}],"wednesday":[{"open":"08:00","close":"23:30"}]}'
  from (select id, right(id::text,7)::int i from public.places where slug like 'm7999-%') x where x.id=p.id;
  update public.place_google g set google_name='P', google_stars_overall = case when i%23=0 then null else (3+(i%20)/10.0) end,
    google_review_count = case when i%29=0 then 0 else (i*37)%9000 end
  from (select id, right(id::text,7)::int i from public.places where slug like 'm7999-%') x where x.id=g.place_id;
  update public.place_enrichment e set visiting_weights = (select array_agg(((k%24)*2)::float8 order by k) from generate_series(0,167) k)
  from public.places p where p.id=e.place_id and p.slug like 'm7999-%';
  begin
    update public.place_foursquare f set foursquare_popularity = (right(place_id::text,7)::int%100)/100.0
     where place_id::text like '00000000-0000-4000-8000-79990%';
  exception when others then raise warning 'PROBE fsq: %', sqlerrm; end;
  begin
    update public.place_settings s set prepayments=true, voucher_200=true, voucher_5000=(right(place_id::text,7)::int%2=0)
     where place_id::text like '00000000-0000-4000-8000-79990%' and right(place_id::text,7)::int%3=0;
  exception when others then raise warning 'PROBE settings: %', sqlerrm; end;
end $f$;

create function pg_temp.diffs() returns int language sql as $f$
  select (select count(*) from cat_in i, cfg where
            pg_temp.old_catalog_rank_lanes(i.lat,i.lng,i.fam,i.known,i.act,cfg.c)
            is distinct from public.catalog_rank_lanes(i.lat,i.lng,i.fam,i.known,i.act,cfg.c))::int
       + (select count(*) from map_in i, cfg where
            pg_temp.old_map_rank_lanes(i.lat,i.lng,i.r,i.s,i.n_,i.w,i.e,i.fam,i.known,true,cfg.c,i.lim)
            is distinct from public.map_rank_lanes(i.lat,i.lng,i.r,i.s,i.n_,i.w,i.e,i.fam,i.known,true,cfg.c,i.lim))::int
$f$;

create function pg_temp.bench(p_label text, p_reps int, p_replan boolean) returns void language plpgsql as $f$
declare q text; k text; ver text; t0 timestamptz; r record; j jsonb;
  c jsonb := (select cfg.c from cfg where n=1); m jsonb := (select cfg.c from cfg where n=2); s0 bigint; s1 bigint;
begin
  create temp table if not exists tm(label text, k text, ver text, rep int, ms float8);
  for rep in 1..p_reps loop
    foreach k in array array['home','map5km','mapcity'] loop
      foreach ver in array case when rep%2=0 then array['old','new'] else array['new','old'] end loop
        q := case when ver='old' then 'pg_temp.old_' else 'public.' end;
        q := 'select '||q|| case k
          when 'home' then 'catalog_rank_lanes(25.66,-100.31,array[]::text[],array[''restaurants'',''tacos'',''coffee'',''dinner''],true,$1)'
          when 'map5km' then 'map_rank_lanes(25.66,-100.31,5,25.615,25.705,-100.36,-100.26,array[]::text[],array[''restaurants'',''tacos'',''coffee'',''dinner''],true,$1,200)'
          else 'map_rank_lanes(25.66,-100.31,30,25.39,25.93,-100.61,-100.01,array[]::text[],array[''restaurants'',''tacos'',''coffee'',''dinner''],true,$1,200)' end;
        if p_replan then execute 'discard plans'; end if;
        t0 := clock_timestamp();
        execute q into j using case when k='home' then c else m end;
        insert into tm values (p_label,k,ver,rep, extract(epoch from clock_timestamp()-t0)*1000);
      end loop;
    end loop;
  end loop;
  for r in select t.k, t.ver, percentile_cont(0.5) within group (order by ms) med, avg(ms) av, min(ms) mn from tm t
            where label=p_label and rep>p_reps/5 group by 1,2 order by 1,2 desc loop
    raise warning 'PROBE % % %: median % avg % min % ms', p_label, r.k, r.ver, round(r.med::numeric,3), round(r.av::numeric,3), round(r.mn::numeric,3);
  end loop;
  foreach ver in array array['pg_temp.old_','public.'] loop
    s0 := pg_stat_get_xact_numscans('public.places_lat_lng_idx'::regclass);
    execute 'select '||ver||'map_rank_lanes(25.66,-100.31,5,25.615,25.705,-100.36,-100.26,array[]::text[],array[''tacos''],true,$1,200)' into j using m;
    s1 := pg_stat_get_xact_numscans('public.places_lat_lng_idx'::regclass);
    raise warning 'PROBE % box index scans % = %, read %', p_label, ver, s1-s0, j->>'read';
  end loop;
end $f$;

select pg_temp.seed(5);
analyze public.places; analyze public.place_google; analyze public.place_enrichment; analyze public.place_foursquare;
select is(pg_temp.diffs(), 0, 'five places: same answers');
select pg_temp.bench('n5-warm', 200, false);
select pg_temp.bench('n5-replan', 60, true);

select pg_temp.seed(3000);
analyze public.places; analyze public.place_google; analyze public.place_enrichment; analyze public.place_foursquare; analyze public.place_settings;
select is(pg_temp.diffs(), 0, '3000 places: same answers');
select pg_temp.bench('n3000-warm', 25, false);
do $$ declare j jsonb; begin
  j := public.catalog_rank_lanes(25.66,-100.31,array[]::text[],array['tacos'],true,(select c from cfg where n=5));
  raise warning 'PROBE sanity read % ids % premier %', j->>'read', jsonb_array_length(j->'ids'), jsonb_array_length(j->'premier');
end $$;
select isnt(1, 1, 'PROBE done, fail on purpose so output is printed');
select * from finish();
rollback;
