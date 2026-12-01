-- Timing reads the whole week (MESITA-5408). Pato, 2026-12-01: "(weights
-- array * current time array) * exponent … the exponent must be computed at
-- the end" and "build the manual array … save the array and display its
-- values".
--
--   Hour weights  discovery_timing_weights(): 168 hand-built values, index 1 =
--                 this hour, 168 = the last hour of the week. 1.00 now, a fast
--                 fall over six hours, then a slow fall that never drops
--                 below 0.15.
--   Rush now      discovery_availability: Σ weight[i] × Rush[(this hour + i)
--                 mod 168] ÷ Σ weights, on the place's own clock. A weighted
--                 average of the Rush table, so 10 for a place evenly busy and
--                 open all week. By the hour: the 10-hour halving window, the
--                 minute maths and the 45-minute last seating are gone.
--   Timing        ((1 + Rush now) / 11) ^ the lane's exponent, unchanged in
--                 catalog_rank_lanes: the exponent is applied once, at the end.
--
-- TS twins: local-time.ts TIMING_HOUR_WEIGHTS / availability; the admin's
-- catalog.ts TIMING_HOUR_WEIGHTS (timing-weights.test.ts pins all three).

create or replace function public.discovery_timing_weights()
 returns double precision[]
 language sql
 immutable
 set search_path to 'public'
as $function$
  select array[
    1.00, 0.96, 0.82, 0.66, 0.53, 0.45, 0.40, 0.37, 0.35, 0.34, 0.33, 0.32, 0.31, 0.31, 0.30, 0.30, 0.30, 0.29, 0.29, 0.29, 0.29, 0.28, 0.28, 0.28,
    0.27, 0.27, 0.27, 0.27, 0.27, 0.27, 0.27, 0.27, 0.26, 0.26, 0.26, 0.26, 0.26, 0.26, 0.26, 0.26, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25,
    0.24, 0.24, 0.24, 0.24, 0.24, 0.24, 0.24, 0.24, 0.23, 0.23, 0.23, 0.23, 0.23, 0.23, 0.23, 0.23, 0.22, 0.22, 0.22, 0.22, 0.22, 0.22, 0.22, 0.22,
    0.21, 0.21, 0.21, 0.21, 0.21, 0.21, 0.21, 0.21, 0.21, 0.21, 0.21, 0.21, 0.20, 0.20, 0.20, 0.20, 0.20, 0.20, 0.20, 0.20, 0.20, 0.20, 0.20, 0.20,
    0.19, 0.19, 0.19, 0.19, 0.19, 0.19, 0.19, 0.19, 0.19, 0.19, 0.19, 0.19, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18,
    0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.16, 0.16, 0.16, 0.16, 0.16, 0.16, 0.16, 0.16,
    0.16, 0.16, 0.16, 0.16, 0.16, 0.16, 0.16, 0.16, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15
  ]::double precision[];
$function$;

comment on function public.discovery_timing_weights() is
  'MESITA-5408: Timing''s hour weights, 168 hand-built values (index 1 = this hour, 168 = the last hour of the week). discovery_availability multiplies them by the place''s Rush table read from the current hour. Twin of local-time.ts TIMING_HOUR_WEIGHTS. Service role only.';

revoke all on function public.discovery_timing_weights() from public, anon, authenticated;
grant execute on function public.discovery_timing_weights() to service_role;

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
  hour_w constant double precision[] := public.discovery_timing_weights();
  z text;
  loc timestamp;
  h0 int;
  i int;
  total double precision := 0;
  w_sum double precision := 0;
begin
  -- p_hours is unused since MESITA-5408 (the Rush table already holds the
  -- open hours); kept so the callers' signature holds. No Rush table = no
  -- open hour = null (the caller reads 0, closed).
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

  -- This hour of the week on the place's clock, then one whole week ahead.
  h0 := extract(dow from loc)::int * 24 + extract(hour from loc)::int;
  for i in 0..167 loop
    total := total + hour_w[i + 1] * p_weights[((h0 + i) % 168) + 1];
    w_sum := w_sum + hour_w[i + 1];
  end loop;
  return greatest(0, total / w_sum);
end;
$function$;

comment on function public.catalog_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, double precision, double precision, double precision, double precision, double precision, double precision, double precision, double precision) is
  'MESITA-5030, MESITA-5150, MESITA-5212, MESITA-5250, MESITA-5287, MESITA-5320, MESITA-5364, MESITA-5408: Premier × Google × Foursquare × Offers × Timing × Proximity. Premier is the plan factor (p_premier_1 Pro, p_premier_2 Max, 1 for no plan) ^ the row''s Premier exponent. Offers is the number of vouchers on, 0–4 ^ Offers exponent, and 1 when the exponent is 0. Timing is ((1 + R) / 11) ^ the row''s Timing exponent, R = discovery_availability, the place''s Rush now: its Rush table (1680 units a week on its open hours) read from the current hour one week ahead, each hour times discovery_timing_weights(), divided by the weights'' sum (10 for a place evenly busy and open all week; 0, closed, with no hours), and 1 when the exponent is 0. A null Foursquare score is a 1× boost. Organic ranks every gated place (ids); Inorganic ranks every gated place too (inorganic), and premier is its Pro and Max ids in the same order. jsonb {read, ids, inorganic, premier, inorganic_total}. Service role only (consumer-web-list-catalog).';

-- Live Timing exponents were tuned for the 10-hour Rush, where open against
-- closed was about 15×. Read over the whole week it is about 1.1×, so the
-- exponents move up (decision, measured on the live Monterrey places over 18
-- top-10 lists: these values keep as much of each list as the old ones did):
-- Nearby 2 → 16, Popular and Map 0.33 → 4. Pay Bill and Buy Credits stay 0.
update public.app_config c
   set discovery_config = (
     select jsonb_set(c.discovery_config, '{params,recipes}',
              (c.discovery_config #> '{params,recipes}') || jsonb_object_agg(k,
                v || jsonb_build_object('timingExp', case when k in ('nearby', 'nearbyPremier') then 16 else 4 end)))
       from jsonb_each(c.discovery_config #> '{params,recipes}') e(k, v)
      where k in ('nearby', 'nearbyPremier', 'popular', 'popularPremier', 'map', 'mapPremier') and v ? 'timingExp')
 where c.id = 1
   -- Only a row that stores its own Timing exponent (the live one): a lane
   -- without the key reads the code default, the same values.
   and exists (select 1 from jsonb_each(c.discovery_config #> '{params,recipes}') e(k, v)
                where k in ('nearby', 'nearbyPremier', 'popular', 'popularPremier', 'map', 'mapPremier') and v ? 'timingExp');
