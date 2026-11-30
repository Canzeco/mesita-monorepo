-- MESITA-5242: Timing — open places rank higher.
--
-- Pato, 2026-11-29: "add new filter in all. Open or Close. it just puts
-- higher the open places. is an extra signal, an extra column. Call it
-- Timing. i want to control the parameters. off is 1. on is 3 or 5 or
-- whatever numb."
--
-- Every lane gains a Timing factor (params.recipes.<row>.timingFactor,
-- 1–20, default 1 = off). Score × the factor when the place is open now,
-- read from its weekly `hours` on its own zone's clock; × 1 when closed or
-- when it has no hours (never lowered). discovery_open_now is the SQL twin
-- of local-time.ts isOpenAt + placeZone (overnight ranges included).
--
-- catalog_rank_lanes gains two defaulted arguments (p_organic_timing,
-- p_ad_timing), so the old 23-argument signature is dropped first: a
-- second overload would make every named call ambiguous. Body:
-- 20261129180000's, plus open_now and the Timing multiplier.

create or replace function public.discovery_open_now(
  p_hours jsonb,
  p_zone text,
  p_lng double precision,
  p_at timestamptz default now()
)
 returns boolean
 language plpgsql
 stable
 security invoker
 set search_path to 'public'
as $function$
declare
  days constant text[] := array['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  z text;
  loc timestamp;
  di int;
  now_min int;
  has_any boolean;
  r jsonb;
  o int;
  c int;
begin
  if p_hours is null or jsonb_typeof(p_hours) <> 'object' then
    return null;
  end if;
  select bool_or(jsonb_typeof(p_hours -> d) = 'array' and jsonb_array_length(p_hours -> d) > 0)
    into has_any
    from unnest(days) as d;
  if not coalesce(has_any, false) then
    return null;
  end if;

  -- placeZone: the stamped zone, else mexicoZone(lng).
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
    loc := p_at at time zone 'America/Mexico_City';
  end;
  di := extract(dow from loc)::int;  -- 0 = Sunday, like DAY_KEYS
  now_min := extract(hour from loc)::int * 60 + extract(minute from loc)::int;

  -- Today's ranges: same-day covers [open, close); overnight (close <= open)
  -- is open from `open` to midnight.
  for r in
    select e from jsonb_array_elements(
      case when jsonb_typeof(p_hours -> days[di + 1]) = 'array' then p_hours -> days[di + 1] else '[]'::jsonb end) e
  loop
    o := public.discovery_hhmm(r ->> 'open');
    c := public.discovery_hhmm(r ->> 'close');
    continue when o is null or c is null;
    if o < c then
      if now_min >= o and now_min < c then return true; end if;
    elsif now_min >= o then
      return true;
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
    if c <= o and now_min < c then return true; end if;
  end loop;
  return false;
end;
$function$;

-- toMinutes: "HH:mm" → minutes past midnight; 24:00 allowed; else null.
create or replace function public.discovery_hhmm(p text)
 returns int
 language sql
 immutable
 set search_path to 'public'
as $function$
  select case
           when p ~ '^\s*\d{1,2}:\d{2}\s*$' then
             case
               when split_part(btrim(p), ':', 1)::int <= 24 and split_part(btrim(p), ':', 2)::int <= 59
                 then split_part(btrim(p), ':', 1)::int * 60 + split_part(btrim(p), ':', 2)::int
             end
         end
$function$;

revoke all on function public.discovery_hhmm(text) from public, anon, authenticated;
grant execute on function public.discovery_hhmm(text) to service_role;
revoke all on function public.discovery_open_now(jsonb, text, double precision, timestamptz) from public, anon, authenticated;
grant execute on function public.discovery_open_now(jsonb, text, double precision, timestamptz) to service_role;

drop function if exists public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision);

create function public.catalog_rank_lanes(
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
  p_organic_timing double precision default 1,
  p_ad_timing double precision default 1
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
           -- Timing (MESITA-5242): read only when a lane turns it on.
           case
             when greatest(coalesce(p_organic_timing, 1), coalesce(p_ad_timing, 1)) > 1
               then public.discovery_open_now(p.hours, p.timezone, p.lng::double precision, now())
           end as open_now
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
           * (case when x.open_now is true and coalesce(p_organic_timing, 1) > 1 then p_organic_timing else 1 end) as final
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
           * (case when x.open_now is true and coalesce(p_ad_timing, 1) > 1 then p_ad_timing else 1 end) as final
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
  'MESITA-5030, MESITA-5150, MESITA-5212, MESITA-5242: Premier × Google × Foursquare × Offers × Timing × Proximity. Premier is the plan factor (p_premier_1 Pro, p_premier_2 Max, 1 for no plan) ^ the row''s Premier exponent. Offers is the number of vouchers on, 0–4 ^ Offers exponent, and 1 when the exponent is 0. Timing is the row''s Timing factor when the place is open now (discovery_open_now), else 1; 1 = off. A null Foursquare score is a 1× boost. Organic ranks every gated place (ids); Inorganic ranks every gated place too (inorganic), and premier is its Pro and Max ids in the same order. jsonb {read, ids, inorganic, premier, inorganic_total}. Service role only (consumer-web-list-catalog).';

revoke all on function public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) from public, anon, authenticated;
grant execute on function public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) to service_role;
