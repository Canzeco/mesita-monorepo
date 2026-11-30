-- MESITA-5287: Peak — a place ranks higher at its busy hours.
--
-- Pato, 2026-11-30: "Even if the place is open … tacos in the noon is just
-- weird … my point is to actually boost/penalize if it's not a peak hour."
--
-- x = how close this hour (the place's own clock) is to its busiest hours,
-- 0–1 (discovery_peak, the SQL twin of _shared/peak-hours.ts peakFit):
--   1. Foursquare's busiest hours (place_profiles.foursquare_details
--      .hours_popular, exposed on the profiles view as peak_hours): 1 inside
--      a window, falling linearly to 0 over the 60 minutes on each side; a
--      "+HHMM" close is the next day, and the week wraps (Sunday → Monday);
--   2. else the families: a fixed 24-hour table per time-bound family
--      (breakfast, brunch, coffee, dinner, tacos, drinks, night_out), the
--      best of the place's; tacos at noon is 0;
--   3. else null, read as 0.5.
-- Peak = (0.5 + 0.5·x) ^ the lane's Peak exponent; 0 = off.
--
-- The profiles view gains peak_hours at its end (create or replace keeps
-- every other column, grant and trigger). catalog_rank_lanes gains
-- p_organic_peak_exp / p_ad_peak_exp, default 0, so the Edge Function that
-- is live while this lands still resolves its named call (Peak off).

create or replace view public.profiles with (security_invoker = true) as
 SELECT p.id,
    p.created_at,
    p.updated_at,
    p.google_place_id,
    p.google_types,
    p.prepay_enabled,
    p.payments_enabled,
    u.slug,
    p.name,
    p.category,
    p.price_level,
    u.state,
    p.lat,
    p.lng,
    p.address,
    p.timezone,
    p.closes_at,
    p.phone,
    p.pitch,
    p.story,
    p.photos,
    p.website_url,
    p.instagram_url,
    p.facebook_url,
    p.whatsapp_url,
    p.opentable_url,
    p.uber_eats_url,
    p.google_maps_url,
    p.hours,
    p.embedding,
    p.description,
    p.menu_pdf_url,
    p.tags,
    p.google_stars_overall,
    p.google_review_count,
    p.instagram_followers_count,
    u.currency,
    p.menu_pdf_name,
    p.enriched_at,
    p.enrichment_sources,
    p.zone,
    p.city,
    p.facebook_followers,
    p.google_reviews,
    p.menus,
    p.popular_times,
    p.products,
    p.category_label,
    u.content_state,
    p.embedding_source_text,
    p.google_name,
    p.reservation_channel,
    p.reservation_target,
    p.business_state,
    p.business_state_at,
    p.request_count,
    place_family_keys(p.family_keys, p.google_types, p.category) AS family_keys,
    p.reservations_enabled,
    p.google_address,
    p.source_sync,
    p.google_tags,
    u.boost_tier,
    p.google_source_types,
    COALESCE(p.profile_photo, p.photos[1]) AS profile_photo,
    p.foursquare_place_id,
    p.foursquare_url,
    p.foursquare_popularity,
    p.foursquare_popularity_at,
    p.foursquare_details -> 'hours_popular' AS peak_hours
   FROM places u
     JOIN place_profiles p ON p.id = u.id;

create or replace function public.discovery_peak(
  p_peak jsonb,
  p_families text[],
  p_zone text,
  p_lng double precision,
  p_at timestamptz default now()
)
 returns double precision
 language plpgsql
 stable
 security invoker
 set search_path to 'public'
as $function$
declare
  ramp_min constant double precision := 60;
  week_min constant int := 10080;
  -- The family fallback, hour 0 … 23 (peak-hours.ts PEAK_FAMILY_PROFILES).
  fam_hours constant jsonb := '{
    "breakfast": [0,0,0,0,0,0,0.5,1,1,1,1,1,0.5,0,0,0,0,0,0,0,0,0,0,0],
    "brunch":    [0,0,0,0,0,0,0,0,0.5,1,1,1,1,1,0.5,0,0,0,0,0,0,0,0,0],
    "coffee":    [0,0,0,0,0,0,0.5,1,1,1,1,1,1,1,1,1,1,1,1,0.5,0.5,0,0,0],
    "dinner":    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0.5,1,1,1,1,0.5],
    "tacos":     [1,1,0.5,0,0,0,0,0.5,0.5,0.5,0.5,0,0,0,0,0,0,0,0.5,1,1,1,1,1],
    "drinks":    [1,1,0.5,0,0,0,0,0,0,0,0,0,0,0.5,0.5,0.5,0.5,0.5,1,1,1,1,1,1],
    "night_out": [1,1,1,1,0.5,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0.5,1,1]
  }'::jsonb;
  z text;
  loc timestamp;
  hr int;
  wm int;
  w jsonb;
  m text[];
  dy int;
  o int;
  c int;
  s int;
  e int;
  t int;
  d double precision;
  n int := 0;
  best double precision := 0;
  fam double precision;
begin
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
    loc := p_at at time zone 'America/Mexico_City';
  end;
  hr := extract(hour from loc)::int;
  wm := (extract(isodow from loc)::int - 1) * 1440 + hr * 60 + extract(minute from loc)::int;

  if p_peak is not null and jsonb_typeof(p_peak) = 'array' then
    for w in select x from jsonb_array_elements(p_peak) x loop
      continue when jsonb_typeof(w) <> 'object';
      continue when coalesce(w ->> 'day', '') !~ '^[1-7]$';
      dy := (w ->> 'day')::int;
      m := regexp_match(btrim(coalesce(w ->> 'open', '')), '^(\+)?(\d{2})(\d{2})$');
      continue when m is null or m[2]::int > 24 or m[3]::int > 59;
      o := (case when m[1] is not null then 1440 else 0 end) + m[2]::int * 60 + m[3]::int;
      m := regexp_match(btrim(coalesce(w ->> 'close', '')), '^(\+)?(\d{2})(\d{2})$');
      continue when m is null or m[2]::int > 24 or m[3]::int > 59;
      c := (case when m[1] is not null then 1440 else 0 end) + m[2]::int * 60 + m[3]::int;
      if c <= o then c := c + 1440; end if;
      s := (dy - 1) * 1440 + o;
      e := (dy - 1) * 1440 + c;
      n := n + 1;
      foreach t in array array[wm - week_min, wm, wm + week_min] loop
        d := case when t < s then s - t when t >= e then t - e else 0 end;
        best := greatest(best, greatest(0, 1 - d / ramp_min));
      end loop;
    end loop;
    if n > 0 then
      return best;
    end if;
  end if;

  select max((fam_hours -> f ->> hr)::double precision)
    into fam
    from unnest(coalesce(p_families, '{}'::text[])) f
   where fam_hours ? f;
  return fam;
end;
$function$;

revoke all on function public.discovery_peak(jsonb, text[], text, double precision, timestamptz) from public, anon, authenticated;
grant execute on function public.discovery_peak(jsonb, text[], text, double precision, timestamptz) to service_role;

drop function if exists public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision);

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
           -- Timing (MESITA-5250): availability over the next 10 hours, read
           -- only when a lane's exponent is above 0. Null = no hours.
           case
             when greatest(coalesce(p_organic_timing_exp, 0), coalesce(p_ad_timing_exp, 0)) > 0
               then public.discovery_availability(p.hours, p.timezone, p.lng::double precision, now())
           end as avail,
           -- Peak (MESITA-5287): how close this hour is to the place's
           -- busiest hours (Foursquare's, else its families'), read only
           -- when a lane's exponent is above 0. Null = unknown.
           case
             when greatest(coalesce(p_organic_peak_exp, 0), coalesce(p_ad_peak_exp, 0)) > 0
               then public.discovery_peak(p.peak_hours, coalesce(p.family_keys, '{}'::text[]), p.timezone, p.lng::double precision, now())
           end as peak_x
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
                else power(0.5 + 0.5 * coalesce(x.avail, 0.5), p_organic_timing_exp)
              end)
           * (case
                when coalesce(p_organic_peak_exp, 0) <= 0 then 1
                else power(0.5 + 0.5 * coalesce(x.peak_x, 0.5), p_organic_peak_exp)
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
                else power(0.5 + 0.5 * coalesce(x.avail, 0.5), p_ad_timing_exp)
              end)
           * (case
                when coalesce(p_ad_peak_exp, 0) <= 0 then 1
                else power(0.5 + 0.5 * coalesce(x.peak_x, 0.5), p_ad_peak_exp)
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
  'MESITA-5030, MESITA-5150, MESITA-5212, MESITA-5250, MESITA-5287: Premier × Google × Foursquare × Offers × Timing × Peak × Proximity. Premier is the plan factor (p_premier_1 Pro, p_premier_2 Max, 1 for no plan) ^ the row''s Premier exponent. Offers is the number of vouchers on, 0–4 ^ Offers exponent, and 1 when the exponent is 0. Timing is (0.5 + 0.5·x) ^ the row''s Timing exponent, x = discovery_availability over the next 10 hours (0.5 with no hours), and 1 when the exponent is 0. Peak is (0.5 + 0.5·x) ^ the row''s Peak exponent, x = discovery_peak (Foursquare busiest hours, else the family table; 0.5 when neither), and 1 when the exponent is 0. A null Foursquare score is a 1× boost. Organic ranks every gated place (ids); Inorganic ranks every gated place too (inorganic), and premier is its Pro and Max ids in the same order. jsonb {read, ids, inorganic, premier, inorganic_total}. Service role only (consumer-web-list-catalog).';

revoke all on function public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) from public, anon, authenticated;
grant execute on function public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) to service_role;
