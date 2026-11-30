-- MESITA-5264: Timing reads the next 10 hours, not 3.
--
-- Pato, 2026-11-30, locking the function: window 10 h, weight halving every
-- hour, 45-min last seating, floor 0.5, no hours = 0.5. Only the window
-- changes (180 → 600 min): the first hour still weighs half of everything, so
-- "open now, closes in 2h" (x 0.58) still beats "opens in 90 min" (0.35), and
-- a place opening in 3h05 no longer scores the same as one closed all day.
-- x = Σ (2^(−a/60) − 2^(−b/60)) ÷ (1 − 2^(−10)). The twin is local-time.ts
-- availability (AVAILABILITY_WINDOW_MIN = 600).

create or replace function public.discovery_availability(
  p_hours jsonb,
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
  days constant text[] := array['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  window_min constant double precision := 600;
  last_seating_min constant double precision := 45;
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

  for sp in
    select t.s, t.e from unnest(starts, ends) as t(s, e) where t.e > t.s order by t.s
  loop
    if cur_s is not null and sp.s <= cur_e + interval '1 minute' then
      cur_e := greatest(cur_e, sp.e);
    else
      if cur_s is not null then
        a := greatest(0, extract(epoch from (cur_s - p_at)) / 60);
        b := least(window_min, extract(epoch from (cur_e - p_at)) / 60 - last_seating_min);
        if b > a then total := total + power(2, -a / 60) - power(2, -b / 60); end if;
      end if;
      cur_s := sp.s;
      cur_e := sp.e;
    end if;
  end loop;
  if cur_s is not null then
    a := greatest(0, extract(epoch from (cur_s - p_at)) / 60);
    b := least(window_min, extract(epoch from (cur_e - p_at)) / 60 - last_seating_min);
    if b > a then total := total + power(2, -a / 60) - power(2, -b / 60); end if;
  end if;

  return least(1, greatest(0, total / (1 - power(2, -window_min / 60))));
end;
$function$;

revoke all on function public.discovery_availability(jsonb, text, double precision, timestamptz) from public, anon, authenticated;
grant execute on function public.discovery_availability(jsonb, text, double precision, timestamptz) to service_role;
