-- Timing is six periods (MESITA-5421). Designed with Pato, 2026-12-02; it
-- replaces the 168 hand-built hour weights of MESITA-5408.
--
--   Rush now   discovery_availability: the average of six periods read from
--              this hour on the place's own clock, each worth 1/6.
--                p0  now           open this minute: 2; closed: 0
--                p1  +1            the Rush of the next hour
--                p2  +2 … +9       the average Rush of the next 8 hours
--                p3  +10 … +36     of the next 27
--                p4  +37 … +100    of the next 64
--                p5  +101 … +225   of the next 125, cycling past the week
--              Rush is read with an average hour of the week as 1 (the
--              stored 1,680 units ÷ 10). p0 is the card's own Open or Closed,
--              to the minute; it reads 2 because a typical open hour holds
--              about twice the average hour.
--   Timing     Rush now ^ the lane's exponent, applied once, at the end. No
--              (1 + R) / 11. A place with no hours reads 0.01: last.
--   Exponents  Nearby 3, Popular and the Map 0.5, Pay Bill and Buy Credits 0.
--
-- TS twins: local-time.ts TIMING_PERIOD_HOURS / TIMING_OPEN_NOW /
-- availability; the admin's catalog.ts (timing-weights.test.ts pins them).

create or replace function public.discovery_timing_periods()
 returns int[]
 language sql
 immutable
 set search_path to 'public'
as $function$
  select array[1, 8, 27, 64, 125]::int[];
$function$;

comment on function public.discovery_timing_periods() is
  'MESITA-5421: hours in each Timing period after this hour, p1 to p5 (the cubes 1 to 5). p0 is this hour, read as open or closed. Twin of local-time.ts TIMING_PERIOD_HOURS. Service role only.';

revoke all on function public.discovery_timing_periods() from public, anon, authenticated;
grant execute on function public.discovery_timing_periods() to service_role;

create or replace function public.discovery_availability(
  p_hours jsonb,
  p_zone text,
  p_lng double precision,
  p_at timestamptz default now(),
  p_weights double precision[] default null
)
 returns double precision
 language plpgsql
 stable
 security invoker
 set search_path to 'public'
as $function$
declare
  days constant text[] := array['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  spans constant int[] := public.discovery_timing_periods();
  open_now constant double precision := 2;
  rush_normal constant double precision := 10;
  z text;
  loc timestamp;
  di int;
  h0 int;
  now_min int;
  is_open boolean := false;
  r jsonb;
  o int;
  c int;
  span int;
  ahead int := 1;
  j int;
  part double precision;
  total double precision;
begin
  -- No Rush table = no open hour = null (the caller reads it as closed).
  if p_weights is null or array_length(p_weights, 1) is distinct from 168 then
    return null;
  end if;

  -- placeZone: the stamped zone, else mexicoZone(lng); an unknown zone reads
  -- America/Mexico_City (zoneOr).
  z := coalesce(nullif(btrim(p_zone), ''),
         case
           when p_lng is null then 'America/Mexico_City'
           when p_lng <= -110 then 'America/Tijuana'
           when p_lng >= -89 then 'America/Cancun'
           else 'America/Mexico_City'
         end);
  begin
    loc := p_at at time zone z;
  exception when others then
    z := 'America/Mexico_City';
    loc := p_at at time zone z;
  end;
  di := extract(dow from loc)::int;  -- 0 = Sunday, like DAY_KEYS
  h0 := di * 24 + extract(hour from loc)::int;
  now_min := extract(hour from loc)::int * 60 + extract(minute from loc)::int;

  -- p0: open this minute (isOpenAt). Today's ranges: same-day covers
  -- [open, close); overnight (close <= open) is open from `open` to midnight.
  if p_hours is not null and jsonb_typeof(p_hours) = 'object' then
    for r in
      select e from jsonb_array_elements(
        case when jsonb_typeof(p_hours -> days[di + 1]) = 'array' then p_hours -> days[di + 1] else '[]'::jsonb end) e
    loop
      o := public.discovery_hhmm(r ->> 'open');
      c := public.discovery_hhmm(r ->> 'close');
      continue when o is null or c is null;
      if (o < c and now_min >= o and now_min < c) or (o >= c and now_min >= o) then
        is_open := true;
      end if;
    end loop;
    -- Yesterday's overnight range spills into [midnight, close).
    for r in
      select e from jsonb_array_elements(
        case when jsonb_typeof(p_hours -> days[((di + 6) % 7) + 1]) = 'array'
             then p_hours -> days[((di + 6) % 7) + 1] else '[]'::jsonb end) e
    loop
      o := public.discovery_hhmm(r ->> 'open');
      c := public.discovery_hhmm(r ->> 'close');
      continue when o is null or c is null;
      if c <= o and now_min < c then
        is_open := true;
      end if;
    end loop;
  end if;
  total := case when is_open then open_now else 0 end;

  -- p1 … p5: the average Rush of each period, an average hour = 1.
  foreach span in array spans loop
    part := 0;
    for j in 0..span - 1 loop
      part := part + p_weights[((h0 + ahead + j) % 168) + 1];
    end loop;
    total := total + part / span / rush_normal;
    ahead := ahead + span;
  end loop;
  return total / (1 + array_length(spans, 1));
end;
$function$;

-- The 168 hour weights are gone with their reader.
drop function if exists public.discovery_timing_weights();

-- The ranking: only the Timing term changes, ((1 + R) / 11) ^ exponent to
-- R ^ exponent with a 0.01 floor. Same 25 arguments, so grants hold.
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
  p_ad_offers_exp double precision default 0,
  p_organic_timing_exp double precision default 0,
  p_ad_timing_exp double precision default 0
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
             select case when coalesce(ps.prepayments, false) then
                      (case when coalesce(ps.voucher_200, false) then 1 else 0 end
                       + case when coalesce(ps.voucher_1000, false) then 1 else 0 end
                       + case when coalesce(ps.voucher_5000, false) then 1 else 0 end
                       + case when coalesce(ps.voucher_welcome, false) then 1 else 0 end)
                    else 0 end::double precision
               from public.place_payment_settings ps
              where ps.place_id = p.id
           ), 0) as offer_points,
           -- Timing (MESITA-5421): Rush now, six periods from this hour, read
           -- only when a lane's exponent is above 0. Null = no hours = closed (MESITA-5318).
           case
             when greatest(coalesce(p_organic_timing_exp, 0), coalesce(p_ad_timing_exp, 0)) > 0
               then public.discovery_availability(p.hours, p.timezone, p.lng::double precision, now(), p.visiting_weights)
           end as avail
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
              end)
           * (case
                when coalesce(p_organic_timing_exp, 0) <= 0 then 1
                else power(greatest(coalesce(x.avail, 0), 0.01), p_organic_timing_exp)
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
              end)
           * (case
                when coalesce(p_ad_timing_exp, 0) <= 0 then 1
                else power(greatest(coalesce(x.avail, 0), 0.01), p_ad_timing_exp)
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

comment on function public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) is
  'MESITA-5030, MESITA-5150, MESITA-5212, MESITA-5250, MESITA-5287, MESITA-5320, MESITA-5364, MESITA-5421: Premier × Google × Foursquare × Offers × Timing × Proximity. Premier is the plan factor (p_premier_1 Pro, p_premier_2 Max, 1 for no plan) ^ the row''s Premier exponent. Offers is the number of vouchers on, 0–4 ^ Offers exponent, and 1 when the exponent is 0. Timing is R ^ the row''s Timing exponent, R = discovery_availability, the place''s Rush now: the average of six periods read from the current hour (open this minute 2 else 0, then the average Rush of the next 1, 8, 27, 64 and 125 hours, an average hour of the week = 1; 0.01, last, with no hours), and 1 when the exponent is 0. A null Foursquare score is a 1× boost. Organic ranks every gated place (ids); Inorganic ranks every gated place too (inorganic), and premier is its Pro and Max ids in the same order. jsonb {read, ids, inorganic, premier, inorganic_total}. Service role only (consumer-web-list-catalog).';

-- Live exponents for the new Rush now (decision, measured on 210 real top-10
-- lists per lane): Nearby 8 -> 3, Popular and the Map 4 -> 0.5. Pay Bill and
-- Buy Credits stay 0.
update public.app_config c
   set discovery_config = (
     select jsonb_set(c.discovery_config, '{params,recipes}',
              (c.discovery_config #> '{params,recipes}') || jsonb_object_agg(k,
                v || jsonb_build_object('timingExp', case when k in ('nearby', 'nearbyPremier') then 3 else 0.5 end)))
       from jsonb_each(c.discovery_config #> '{params,recipes}') e(k, v)
      where k in ('nearby', 'nearbyPremier', 'popular', 'popularPremier', 'map', 'mapPremier') and v ? 'timingExp')
 where c.id = 1
   -- Only a row that stores its own Timing exponent (the live one): a lane
   -- without the key reads the code default, the same values.
   and exists (select 1 from jsonb_each(c.discovery_config #> '{params,recipes}') e(k, v)
                where k in ('nearby', 'nearbyPremier', 'popular', 'popularPremier', 'map', 'mapPremier') and v ? 'timingExp');
