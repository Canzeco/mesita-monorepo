-- MESITA-7432: one row of numbers per feed, and 0 turns a factor off.
--
-- Pato, 2026-12-18: "Build the table". Every feed (Proximity, Map, City,
-- Credits, Pay) reads the same ten numbers (`params.feeds`,
-- _shared/discovery/discovery-feed-params.ts), so a 0 must mean the same
-- thing everywhere, and the Map must be able to use distance.
--
--   1. public.discovery_foursquare_boost: exponent 0 is 1x (it was raw^0 = 2x
--      for any place with a score).
--   2. catalog_rank_lanes and map_rank_lanes: Google exponent 0 is 1 for every
--      place, one with no reviews included (it was 0 there).
--   3. catalog_rank_lanes: Distance exponent 0 is 1 for every place (it was
--      one half, and 0 for a place with no coordinates).
--   4. map_rank_lanes: reads halfKm and distanceExp and multiplies by
--      Proximity from the centre. Null, absent or 0 = no Proximity, which is
--      what every caller sends until this PR's functions are live, so no
--      order changes when this runs first.
--
-- The twins are in _shared/discovery/pipeline-signals-score.ts. Signatures,
-- grants and stored config are unchanged. Writes no row. Idempotent.

create or replace function public.discovery_foursquare_boost(
  p_raw double precision,
  p_factor double precision,
  p_exponent double precision)
returns double precision
language sql
immutable
set search_path = 'public'
as $function$
  select case
    when coalesce(p_factor, 0) <= 0 then 1::double precision
    when p_raw is null or p_raw <= 0 then 1::double precision
    when p_exponent is null or p_exponent <= 0 then 1::double precision
    else 1 + p_factor * power(
      least(1::double precision, greatest(0::double precision, p_raw)),
      p_exponent
    )
  end
$function$;

do $rank$
declare
  f regprocedure;
  v_def text;
  v_catalog boolean;
  v_lane text;
  v_old text;
  v_new text;
begin
  foreach f in array array[
    'public.catalog_rank_lanes(double precision,double precision,text[],text[],boolean,jsonb)'::regprocedure,
    'public.map_rank_lanes(double precision,double precision,double precision,double precision,double precision,double precision,double precision,text[],text[],boolean,jsonb,integer)'::regprocedure
  ] loop
    v_def := pg_get_functiondef(f);
    if position('v_organic_google_exp = 0 then 1' in v_def) > 0 then
      continue; -- already rebuilt
    end if;
    v_catalog := f::text like '%catalog_rank_lanes%';

    foreach v_lane in array array['organic', 'ad'] loop
      -- Google off reads 1; Foursquare still applies.
      v_old := replace(
'           (case
              when p.established <= 0 then 0::double precision
              else power(((1 - p.w) * p.established + p.w * p.growth_base)
                           * power(p.stars_clamped, v_LANE_stars_exp - 1), v_LANE_google_exp)
                   * public.discovery_foursquare_boost(p.fsq, v_LANE_fsq_factor, v_LANE_fsq_exp)
            end) as pop_LANE', 'LANE', v_lane);
      v_new := replace(
'           ((case
               when v_LANE_google_exp = 0 then 1::double precision
               when p.established <= 0 then 0::double precision
               else power(((1 - p.w) * p.established + p.w * p.growth_base)
                            * power(p.stars_clamped, v_LANE_stars_exp - 1), v_LANE_google_exp)
             end)
             * public.discovery_foursquare_boost(p.fsq, v_LANE_fsq_factor, v_LANE_fsq_exp)) as pop_LANE', 'LANE', v_lane);
      if position(v_old in v_def) = 0 then
        raise exception 'MESITA-7432: % no longer scores Google the known way', f;
      end if;
      v_def := replace(v_def, v_old, v_new);

      if v_catalog then
        -- Distance off reads 1.
        v_old := replace(
'              when m.km is null then 0
              when m.km <= 0 then 1
              when v_LANE_half_km', 'LANE', v_lane);
        if position(v_old in v_def) = 0 then
          raise exception 'MESITA-7432: % no longer scores distance the known way', f;
        end if;
        v_def := replace(v_def, v_old, replace('              when v_LANE_distance_exp = 0 then 1
', 'LANE', v_lane) || v_old);
      else
        -- The Map's Proximity, from the centre it was asked for.
        v_old := replace('  v_LANE_google_exp double precision :=', 'LANE', v_lane);
        if position(v_old in v_def) = 0 then
          raise exception 'MESITA-7432: % no longer declares its numbers the known way', f;
        end if;
        v_def := replace(v_def, v_old, replace(
'  v_LANE_half_km double precision := (p_config #>> ''{LANE,halfKm}'')::double precision;
  v_LANE_distance_exp double precision := (p_config #>> ''{LANE,distanceExp}'')::double precision;
', 'LANE', v_lane) || v_old);

        v_old := replace('           x.pop_LANE * power(x.factor,', 'LANE', v_lane);
        if position(v_old in v_def) = 0 then
          raise exception 'MESITA-7432: % no longer multiplies its score the known way', f;
        end if;
        v_def := replace(v_def, v_old, replace(
'           (case
              when coalesce(v_LANE_distance_exp, 0) <= 0 or coalesce(v_LANE_half_km, 0) <= 0 then 1
              else 1 / (1 + power(x.km / v_LANE_half_km, v_LANE_distance_exp))
            end) * x.pop_LANE * power(x.factor,', 'LANE', v_lane));
      end if;
    end loop;

    if not v_catalog then
      v_old :=
'    select g.*,
           (case g.tier when 2';
      if position(v_old in v_def) = 0 then
        raise exception 'MESITA-7432: % no longer measures its places the known way', f;
      end if;
      v_def := replace(v_def, v_old,
'    select g.*,
           2 * 6371 * asin(least(1, sqrt(
             power(sin(radians(g.lat - p_lat) / 2), 2) +
             cos(radians(p_lat)) * cos(radians(g.lat)) *
             power(sin(radians(g.lng - p_lng) / 2), 2)
           ))) as km,
           (case g.tier when 2');
    end if;
    execute v_def;
  end loop;
end $rank$;
