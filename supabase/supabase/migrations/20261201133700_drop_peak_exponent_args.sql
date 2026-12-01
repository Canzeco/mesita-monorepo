-- MESITA-5320: catalog_rank_lanes drops the ignored Peak exponents; the
-- profiles view drops peak_hours.
--
-- MESITA-5287's first version (20261130233000) added p_organic_peak_exp /
-- p_ad_peak_exp. MESITA-5287's second version (20261201000000) retired Peak
-- in favor of Visiting hours inside Timing, but kept the two exponents in
-- the signature, IGNORED, because the Edge Function live at the time still
-- sent them by name; it said a follow-up would drop them. That Edge
-- Function (MESITA-5294) has been live since 2026-12-01 and no caller sends
-- p_organic_peak_exp / p_ad_peak_exp any more. Body unchanged from
-- 20261201100000 (neither argument was ever read there); the signature goes
-- from 27 arguments to 25.
--
-- The profiles view keeps peak_hours since MESITA-5287 only because CREATE
-- OR REPLACE VIEW cannot drop a column. This is the follow-up: DROP VIEW +
-- CREATE VIEW, same column list minus peak_hours, with its two INSTEAD OF
-- triggers and its grants recreated exactly (the pattern MESITA-4569 used
-- for the same reason).

drop function if exists public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision);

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

comment on function public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) is
  'MESITA-5030, MESITA-5150, MESITA-5212, MESITA-5250, MESITA-5287, MESITA-5320, MESITA-5364: Premier × Google × Foursquare × Offers × Timing × Proximity. Premier is the plan factor (p_premier_1 Pro, p_premier_2 Max, 1 for no plan) ^ the row''s Premier exponent. Offers is the number of vouchers on, 0–4 ^ Offers exponent, and 1 when the exponent is 0. Timing is ((1 + R) / 11) ^ the row''s Timing exponent, R = discovery_availability, the place''s Rush over the next 10 hours: each usable minute weighted by its hour''s Rush units (Visiting hours scaled to 1680 a week; 10 an hour with no table; 0, closed, with no hours), uncapped, and 1 when the exponent is 0. A null Foursquare score is a 1× boost. Organic ranks every gated place (ids); Inorganic ranks every gated place too (inorganic), and premier is its Pro and Max ids in the same order. jsonb {read, ids, inorganic, premier, inorganic_total}. Service role only (consumer-web-list-catalog).';

revoke all on function public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) from public, anon, authenticated;
grant execute on function public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) to service_role;

-- The profiles view: drop peak_hours. CREATE OR REPLACE VIEW cannot remove a
-- column, so DROP VIEW + CREATE VIEW, same column list minus peak_hours,
-- with its INSTEAD OF triggers and grants recreated (the MESITA-4569
-- pattern, 20261122100000_drop_dead_links.sql).

drop view if exists public.profiles;

create view public.profiles with (security_invoker = true) as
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
    p.visiting_hours,
    p.visiting_weights
   FROM places u
     JOIN place_profiles p ON p.id = u.id;

create trigger profiles_insert_trg instead of insert on public.profiles
  for each row execute function public.profiles_insert();
create trigger profiles_update_trg instead of update on public.profiles
  for each row execute function public.profiles_update();

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant all on public.profiles to service_role;
