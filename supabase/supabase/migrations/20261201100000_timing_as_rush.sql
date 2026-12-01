-- Timing becomes Rush (MESITA-5364). Pato, 2026-12-01: "all places have …
-- units of Rush per week … the function assigns units of rush to each time
-- block … multiply the hour by its corresponding rush value … if there is no
-- data, each place has evenly 10 rush units … build the Rush Table using 1680
-- Rush Units. one per hour."
--
--   Rush table   visiting_weights = the Visiting hours shares (now 24 an hour
--                a day) scaled to 1680 a week; null = no table = 10 an hour.
--                An old 8-a-day table reads as no table until its next build.
--   Rush now     discovery_availability: the next-10-hours sum, each hour half
--                the one before, each usable minute × its hour's Rush units;
--                10 for an evenly busy place open the whole window, uncapped.
--   Timing       ((1 + R) / 11) ^ exponent: 1 at a normal hour, above 1 at a
--                place's own peak, 1/11 closed (closed places still rank).
--
-- TS twins: local-time.ts rushUnits / availability, pipeline-signals.ts
-- timingMultiplier.

create or replace function public.discovery_visit_weights(p_hours jsonb, p_visits jsonb)
 returns double precision[]
 language plpgsql
 immutable
 set search_path to 'public'
as $function$
declare
  days constant text[] := array['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  rush_week constant double precision := 1680;
  i int;
  h int;
  w double precision[];
  v double precision;
  total double precision := 0;
begin
  -- p_hours is unused since MESITA-5364 (opening hours gate the minutes in
  -- discovery_availability); kept so the generated column's expression holds.
  if p_visits is null or jsonb_typeof(p_visits -> 'share') is distinct from 'object' then
    return null;
  end if;
  w := array_fill(0::double precision, array[168]);
  for i in 0..6 loop
    if jsonb_typeof(p_visits -> 'share' -> days[i + 1]) is distinct from 'array'
       or jsonb_array_length(p_visits -> 'share' -> days[i + 1]) <> 24 then
      return null;
    end if;
    for h in 0..23 loop
      v := case when jsonb_typeof(p_visits -> 'share' -> days[i + 1] -> h) = 'number'
                then greatest(0, (p_visits -> 'share' -> days[i + 1] ->> h)::double precision) else 0 end;
      w[i * 24 + h + 1] := v;
      total := total + v;
    end loop;
  end loop;
  if total <= 0 then
    return null;
  end if;
  for i in 1..168 loop w[i] := w[i] / total * rush_week; end loop;
  return w;
end;
$function$;

comment on column public.place_profiles.visiting_weights is
  'MESITA-5364: the Rush table, units per hour of the week (168 = 7 × 24, index dow*24 + hour + 1, summing to 1680), derived from visiting_hours by discovery_visit_weights. Null = no usable table (10 an hour).';

comment on column public.place_profiles.visiting_hours is
  'MESITA-5287, MESITA-5364 Visiting hours: {source: google|model, at, share: {monday..sunday: [24 percents, one per hour]}}, share sums to 100 over the week. Built at Create and by Deep Update; read by Timing as Rush (discovery_availability). Not opening hours.';

-- A stored generated column is recomputed on UPDATE: rebuild every row that
-- has a table under the new function.
update public.place_profiles set visiting_hours = visiting_hours where visiting_hours is not null;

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
  window_min constant double precision := 600;
  last_seating_min constant double precision := 45;
  rush_normal constant double precision := 10;
  z text;
  today date;
  d date;
  k int;
  r jsonb;
  o int;
  c int;
  has_any boolean;
  starts timestamptz[] := '{}';
  ends timestamptz[] := '{}';
  sp record;
  cur_s timestamptz;
  cur_e timestamptz;
  a double precision;
  b double precision;
  total double precision := 0;
  w double precision[] := case when array_length(p_weights, 1) = 168 then p_weights end;
  segs double precision[] := '{}';
  seg int;
  pa double precision;
  pb double precision;
  nxt double precision;
  loc timestamp;
  wt double precision;
begin
  if p_hours is null or jsonb_typeof(p_hours) <> 'object' then
    return null;
  end if;
  select bool_or(jsonb_typeof(p_hours -> dk) = 'array' and jsonb_array_length(p_hours -> dk) > 0)
    into has_any
    from unnest(days) as dk;
  if not coalesce(has_any, false) then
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
    today := (p_at at time zone z)::date;
  exception when others then
    z := 'America/Mexico_City';
    today := (p_at at time zone z)::date;
  end;

  for k in -1..1 loop
    d := today + k;
    for r in
      select e from jsonb_array_elements(
        case when jsonb_typeof(p_hours -> days[extract(dow from d)::int + 1]) = 'array'
             then p_hours -> days[extract(dow from d)::int + 1] else '[]'::jsonb end) e
    loop
      o := public.discovery_hhmm(r ->> 'open');
      c := public.discovery_hhmm(r ->> 'close');
      continue when o is null or c is null;
      starts := starts || ((d + make_interval(mins => o)) at time zone z);
      ends := ends || ((d + make_interval(mins => case when o < c then c else c + 1440 end)) at time zone z);
    end loop;
  end loop;

  -- Usable segments [a, b] in minutes from now, after joining touching ranges.
  for sp in
    select t.s, t.e from unnest(starts, ends) as t(s, e) where t.e > t.s order by t.s
  loop
    if cur_s is not null and sp.s <= cur_e + interval '1 minute' then
      cur_e := greatest(cur_e, sp.e);
    else
      if cur_s is not null then
        a := greatest(0, extract(epoch from (cur_s - p_at)) / 60);
        b := least(window_min, extract(epoch from (cur_e - p_at)) / 60 - last_seating_min);
        if b > a then segs := segs || array[a, b]; end if;
      end if;
      cur_s := sp.s;
      cur_e := sp.e;
    end if;
  end loop;
  if cur_s is not null then
    a := greatest(0, extract(epoch from (cur_s - p_at)) / 60);
    b := least(window_min, extract(epoch from (cur_e - p_at)) / 60 - last_seating_min);
    if b > a then segs := segs || array[a, b]; end if;
  end if;

  -- Each piece inside one local hour weighs that hour's Rush units (10 with
  -- no table).
  seg := 1;
  while seg < coalesce(array_length(segs, 1), 0) loop
    pa := segs[seg];
    pb := segs[seg + 1];
    while pb > pa loop
      loc := (p_at + make_interval(secs => pa * 60)) at time zone z;
      nxt := pa + (3600 - (extract(minute from loc) * 60 + extract(second from loc))) / 60;
      if nxt <= pa then nxt := pb; end if;
      nxt := least(pb, nxt);
      wt := case when w is null then rush_normal
                 else w[extract(dow from loc)::int * 24 + extract(hour from loc)::int + 1] end;
      total := total + wt * (power(2, -pa / 60) - power(2, -nxt / 60));
      pa := nxt;
    end loop;
    seg := seg + 2;
  end loop;

  -- Rush now: 10 for an evenly busy place open the whole window; no cap.
  return greatest(0, total / (1 - power(2, -window_min / 60)));
end;
$function$;

-- Live Nearby exponents were tuned for the old 0.5–1 Timing; uncapped Rush at
-- exponent 4 is far too strong (decision: reset to 1; Pato tunes from there).
update public.app_config
   set discovery_config = jsonb_set(jsonb_set(discovery_config,
         '{params,recipes,nearby,timingExp}', '1'::jsonb, false),
         '{params,recipes,nearbyPremier,timingExp}', '1'::jsonb, false)
 where id = 1
   and discovery_config #> '{params,recipes,nearby}' is not null
   and discovery_config #> '{params,recipes,nearbyPremier}' is not null;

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
  p_ad_timing_exp double precision default 0,
  p_organic_peak_exp double precision default 0,
  p_ad_peak_exp double precision default 0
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
           -- Timing (MESITA-5250, MESITA-5287): availability over the next 10 hours,
           -- each usable hour weighted by its Visiting hours b, read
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
                else power((1 + coalesce(x.avail, 0)) / 11, p_organic_timing_exp)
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
                else power((1 + coalesce(x.avail, 0)) / 11, p_ad_timing_exp)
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



comment on function public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) is
  'MESITA-5030, MESITA-5150, MESITA-5212, MESITA-5250, MESITA-5287, MESITA-5364: Premier × Google × Foursquare × Offers × Timing × Proximity. Premier is the plan factor (p_premier_1 Pro, p_premier_2 Max, 1 for no plan) ^ the row''s Premier exponent. Offers is the number of vouchers on, 0–4 ^ Offers exponent, and 1 when the exponent is 0. Timing is ((1 + R) / 11) ^ the row''s Timing exponent, R = discovery_availability, the place''s Rush over the next 10 hours: each usable minute weighted by its hour''s Rush units (Visiting hours scaled to 1680 a week; 10 an hour with no table; 0, closed, with no hours), uncapped, and 1 when the exponent is 0. A null Foursquare score is a 1× boost. Organic ranks every gated place (ids); Inorganic ranks every gated place too (inorganic), and premier is its Pro and Max ids in the same order. jsonb {read, ids, inorganic, premier, inorganic_total}. Service role only (consumer-web-list-catalog).';

revoke all on function public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) from public, anon, authenticated;
grant execute on function public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) to service_role;
