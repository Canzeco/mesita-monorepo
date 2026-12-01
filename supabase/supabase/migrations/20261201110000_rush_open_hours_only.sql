-- Rush table: closed hours' units move to the open hours (MESITA-5371).
-- Pato, 2026-12-01: "why the place has values when the venue is closed?? …
-- yes, move closed hours units to open hours".
--
-- visiting_weights = discovery_visit_weights(hours, visiting_hours): all 1680
-- units of the week on the hours the place is open (any open minute in that
-- calendar hour; overnight ranges spill to the next day). The Visiting hours
-- shares at open hours are rescaled to 1680; closed hours read 0. With no
-- usable table, or one that gives the open hours nothing, 1680 is split
-- evenly over the open hours (24/7 reads 10). Null only with no open hour.
-- TS twin: local-time.ts rushUnits / openHourGrid.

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
  r jsonb;
  o int;
  c int;
  open_h boolean[];
  open_n int := 0;
  w double precision[];
  v double precision;
  total double precision := 0;
  use_table boolean;
begin
  if p_hours is null or jsonb_typeof(p_hours) <> 'object' then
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
  for i in 1..168 loop
    if open_h[i] then open_n := open_n + 1; end if;
  end loop;
  if open_n = 0 then
    return null;
  end if;

  w := array_fill(0::double precision, array[168]);
  use_table := p_visits is not null and jsonb_typeof(p_visits -> 'share') = 'object';
  if use_table then
    for i in 0..6 loop
      if jsonb_typeof(p_visits -> 'share' -> days[i + 1]) is distinct from 'array'
         or jsonb_array_length(p_visits -> 'share' -> days[i + 1]) <> 24 then
        use_table := false;
        exit;
      end if;
      for h in 0..23 loop
        if open_h[i * 24 + h + 1] and jsonb_typeof(p_visits -> 'share' -> days[i + 1] -> h) = 'number' then
          v := greatest(0, (p_visits -> 'share' -> days[i + 1] ->> h)::double precision);
          w[i * 24 + h + 1] := v;
          total := total + v;
        end if;
      end loop;
    end loop;
  end if;

  for i in 1..168 loop
    w[i] := case
      when not open_h[i] then 0
      when use_table and total > 0 then w[i] / total * rush_week
      else rush_week / open_n
    end;
  end loop;
  return w;
end;
$function$;

comment on column public.place_profiles.visiting_weights is
  'MESITA-5364, MESITA-5371: the Rush table, units per hour of the week (168 = 7 × 24, index dow*24 + hour + 1), all 1680 on the open hours (by visiting_hours, else evenly), derived by discovery_visit_weights. Null = no open hour.';

-- The generated column is recomputed on UPDATE: rebuild every row with hours.
update public.place_profiles set hours = hours where hours is not null;
