-- MESITA-5287: Visiting hours feed Timing.
--
-- Pato, 2026-11-30: "the time function must consider two things, if the place
-- is opening and then the visiting amount … not in absolute terms but in
-- relative terms … of the whole week, how many visits are on that hour."
--
-- 1. place_profiles.visiting_hours jsonb: {source, at, share}; share[day][k] =
--    percent of the week's visits in 3-hour block k (00–03, 03–06, …,
--    21–24) of that calendar day on the place's clock (Deep Update builds it: Google Popular Times, else
--    a model estimate). The profiles view
--    appends it (ranking reads the view).
-- 2. discovery_availability gains p_weights (place_profiles.visiting_weights,
--    a stored generated column from discovery_visit_weights). Each usable minute now weighs b of
--    its local 3-hour block: b = min(1, share ÷ (2 × the mean share over the
--    place's open blocks)), an open block being one with ANY open minute,
--    filed on its calendar day. No usable table: b = ½. The 4-argument version is dropped;
--    its only caller is catalog_rank_lanes, recreated here. Twin:
--    local-time.ts availability + availability.fixtures.ts.
-- 3. Peak (MESITA-5287's first version, 20261130233000) is retired: Visiting
--    hours replace it inside Timing. catalog_rank_lanes keeps its 27-argument
--    signature with p_organic_peak_exp / p_ad_peak_exp IGNORED, because the
--    Edge Function live while this lands still sends them by name; a
--    follow-up drops them. discovery_peak loses its only caller and is
--    dropped. The profiles view keeps peak_hours (a view column cannot be
--    removed by create or replace); the follow-up drops it with the view.
-- 4. No hours now reads x = 0.25, halfway between closed (0) and open at an
--    average hour (0.5), so an open place still beats one with unknown hours.
-- 5. Timing exponents are NOT changed. An open place at an average hour now
--    reads x = ½ instead of 1, so at the same exponent the gap between open
--    and closed is smaller; Pato tunes the exponents in Admin › Discovery
--    ("the exponent is going to be tuned, that is easy").

alter table public.place_profiles add column if not exists visiting_hours jsonb;

comment on column public.place_profiles.visiting_hours is
  'MESITA-5287 Visiting hours: {source: google|model, at, share: {monday..sunday: [8 percents, one per 3-hour block 00–03 … 21–24]}}, share sums to 100 over the week. Built by Deep Update; read by Timing (discovery_availability). Not opening hours.';


-- Weights per 3-hour block (56 = 7 days × 8, index dow*8 + block + 1, dow 0 =
-- Sunday): b = min(1, share ÷ (2 × the mean share over the open blocks)); a
-- block is open when any of its hours has an open minute, on the calendar day
-- it falls on. Null when the table is unusable or gives the open blocks no
-- visits. IMMUTABLE (it reads only its arguments) so it can back a stored
-- generated column: ranking then reads 56 numbers per place instead of
-- re-deriving them on every request (454 ms vs 122 ms for 291 places, measured
-- 2026-11-30). Twin: local-time.ts visitsWeights.
create or replace function public.discovery_visit_weights(p_hours jsonb, p_visits jsonb)
 returns double precision[]
 language plpgsql
 immutable
 set search_path to 'public'
as $function$
declare
  days constant text[] := array['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  block_h constant int := 3;
  nb constant int := 24 / 3;
  i int;
  h int;
  r jsonb;
  o int;
  c int;
  open_h boolean[];
  w double precision[];
  share_v double precision;
  share_sum double precision := 0;
  open_n int := 0;
  mean double precision;
begin
  if p_hours is null or jsonb_typeof(p_hours) <> 'object'
     or p_visits is null or jsonb_typeof(p_visits -> 'share') is distinct from 'object' then
    return null;
  end if;
  open_h := array_fill(false, array[168]);
  for i in 0..6 loop
    for r in
      select e from jsonb_array_elements(
        case when jsonb_typeof(p_hours -> days[i + 1]) = 'array' then p_hours -> days[i + 1] else '[]'::jsonb end) e
    loop
      o := public.discovery_hhmm(r ->> 'open');
      c := public.discovery_hhmm(r ->> 'close');
      continue when o is null or c is null;
      if o < c then
        for h in (o / 60)..least(23, ceil(c / 60.0)::int - 1) loop open_h[i * 24 + h + 1] := true; end loop;
      else
        for h in (o / 60)..23 loop open_h[i * 24 + h + 1] := true; end loop;
        if c > 0 then
          for h in 0..least(23, ceil(c / 60.0)::int - 1) loop open_h[((i + 1) % 7) * 24 + h + 1] := true; end loop;
        end if;
      end if;
    end loop;
  end loop;
  w := array_fill(0::double precision, array[7 * nb]);
  for i in 0..6 loop
    if jsonb_typeof(p_visits -> 'share' -> days[i + 1]) is distinct from 'array'
       or jsonb_array_length(p_visits -> 'share' -> days[i + 1]) <> nb then
      return null;
    end if;
    for h in 0..nb - 1 loop
      share_v := case when jsonb_typeof(p_visits -> 'share' -> days[i + 1] -> h) = 'number'
                      then greatest(0, (p_visits -> 'share' -> days[i + 1] ->> h)::double precision) else 0 end;
      w[i * nb + h + 1] := share_v;
      if true = any (open_h[i * 24 + h * block_h + 1 : i * 24 + (h + 1) * block_h]) then
        share_sum := share_sum + share_v;
        open_n := open_n + 1;
      end if;
    end loop;
  end loop;
  if open_n = 0 or share_sum <= 0 then
    return null;
  end if;
  mean := share_sum / open_n;
  for i in 1..7 * nb loop w[i] := least(1, w[i] / (2 * mean)); end loop;
  return w;
end;
$function$;

revoke all on function public.discovery_visit_weights(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.discovery_visit_weights(jsonb, jsonb) to service_role;

alter table public.place_profiles
  add column if not exists visiting_weights double precision[]
  generated always as (public.discovery_visit_weights(hours, visiting_hours)) stored;

comment on column public.place_profiles.visiting_weights is
  'MESITA-5287: Timing''s b per 3-hour block (56 = 7 × 8, index dow*8 + block + 1), derived from hours and visiting_hours by discovery_visit_weights. Null = no usable table (b = ½).';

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
    p.foursquare_details -> 'hours_popular' AS peak_hours,
    p.visiting_hours,
    p.visiting_weights
   FROM places u
     JOIN place_profiles p ON p.id = u.id;

drop function if exists public.discovery_availability(jsonb, text, double precision, timestamptz);

create function public.discovery_availability(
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
  nb constant int := 24 / 3;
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
  w double precision[] := case when array_length(p_weights, 1) = 56 then p_weights end;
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

  -- Each piece inside one local hour weighs its block's b (½ with no table).
  seg := 1;
  while seg < coalesce(array_length(segs, 1), 0) loop
    pa := segs[seg];
    pb := segs[seg + 1];
    while pb > pa loop
      loc := (p_at + make_interval(secs => pa * 60)) at time zone z;
      nxt := pa + (3600 - (extract(minute from loc) * 60 + extract(second from loc))) / 60;
      if nxt <= pa then nxt := pb; end if;
      nxt := least(pb, nxt);
      wt := case when w is null then 0.5
                 else w[extract(dow from loc)::int * nb + extract(hour from loc)::int / 3 + 1] end;
      total := total + wt * (power(2, -pa / 60) - power(2, -nxt / 60));
      pa := nxt;
    end loop;
    seg := seg + 2;
  end loop;

  return least(1, greatest(0, total / (1 - power(2, -window_min / 60))));
end;
$function$;

revoke all on function public.discovery_availability(jsonb, text, double precision, timestamptz, double precision[]) from public, anon, authenticated;
grant execute on function public.discovery_availability(jsonb, text, double precision, timestamptz, double precision[]) to service_role;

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
           -- only when a lane's exponent is above 0. Null = no hours.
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
                else power(0.5 + 0.5 * coalesce(x.avail, 0.25), p_organic_timing_exp)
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
                else power(0.5 + 0.5 * coalesce(x.avail, 0.25), p_ad_timing_exp)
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
  'MESITA-5030, MESITA-5150, MESITA-5212, MESITA-5250, MESITA-5287: Premier × Google × Foursquare × Offers × Timing × Proximity. Premier is the plan factor (p_premier_1 Pro, p_premier_2 Max, 1 for no plan) ^ the row''s Premier exponent. Offers is the number of vouchers on, 0–4 ^ Offers exponent, and 1 when the exponent is 0. Timing is (0.5 + 0.5·x) ^ the row''s Timing exponent, x = discovery_availability over the next 10 hours with each usable minute weighted by its 3-hour block''s Visiting hours b (½ with no table; 0.25 with no hours), and 1 when the exponent is 0. A null Foursquare score is a 1× boost. Organic ranks every gated place (ids); Inorganic ranks every gated place too (inorganic), and premier is its Pro and Max ids in the same order. jsonb {read, ids, inorganic, premier, inorganic_total}. Service role only (consumer-web-list-catalog).';

revoke all on function public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) from public, anon, authenticated;
grant execute on function public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) to service_role;

drop function if exists public.discovery_peak(jsonb, text[], text, double precision, timestamptz);
