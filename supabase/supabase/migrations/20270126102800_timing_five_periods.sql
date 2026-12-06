-- Timing is five periods (MESITA-6217). Pato, 2026-12-06: "only p0 to p4, but
-- use **4 instead". It drops p5 and swaps the cubes for the fourth powers:
-- p1 +1 (1 h), p2 +2 … +17 (16 h), p3 +18 … +98 (81 h), p4 +99 … +354
-- (256 h, cycling past the week). Each period is worth 1/5.
--
-- p0 reads this hour's Rush when the place is open this minute, else 0
-- (Pato: "p0 is just a copy of p1, it asks if right now the place is open,
-- and if open, multiplies times rush hour"). It was a flat 2.
--
-- discovery_availability reads the spans from discovery_timing_periods() and
-- divides by 1 + their count. Same arguments, so grants hold.
-- TS twins: local-time.ts TIMING_PERIOD_HOURS and the admin's catalog.ts
-- (timing-weights.test.ts pins them).

create or replace function public.discovery_timing_periods()
 returns int[]
 language sql
 immutable
 set search_path to 'public'
as $function$
  select array[1, 16, 81, 256]::int[];
$function$;

comment on function public.discovery_timing_periods() is
  'MESITA-6217: hours in each Timing period after this hour, p1 to p4 (the fourth powers 1 to 4). p0 is this hour, read as open or closed. Twin of local-time.ts TIMING_PERIOD_HOURS. Service role only.';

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
  -- p0 is this hour's Rush when the place is open this minute, else 0
  -- (MESITA-6217: the same reading as p1, gated by the card's Open).
  total := case when is_open then p_weights[(h0 % 168) + 1] / rush_normal else 0 end;

  -- p1 … p4: the average Rush of each period, an average hour = 1.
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
