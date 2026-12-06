-- MESITA-6260 — the Enrich commit's version check moves into the write.
--
-- place_write gains p_expect_updated_at. Given, the `places` update matches
-- only while places.updated_at still equals it; a row that moved answers
-- {ok: false, code: 'stale'} and nothing is written. The Render commit used to
-- read updated_at, spend seconds on synthesis and the photo mirror, then write
-- unguarded, so an operator save in that window was overwritten.
--
-- The old two-argument function is replaced, not overloaded: two place_write
-- functions would make a two-argument call ambiguous. The new argument
-- defaults to null, so a caller still sending (p_id, p_parts) by name works
-- through the deploy window. Body otherwise unchanged from 20270126100400.

drop function if exists public.place_write(uuid, jsonb);

create function public.place_write(p_id uuid, p_parts jsonb, p_expect_updated_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_table text;
  v_part jsonb;
  v_key text;
  v_sets text;
  v_have int;
  v_want int;
  v_rows bigint;
  v_first boolean := true;
begin
  if p_id is null or p_parts is null or jsonb_typeof(p_parts) <> 'object' then
    raise exception 'place_write: id and a parts object are required' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_object_keys(p_parts) k
     where k <> all (array['places', 'place_foursquare', 'place_enrichment', 'place_settings', 'place_google'])
  ) then
    raise exception 'place_write: unknown table in parts' using errcode = '22023';
  end if;
  -- The stamp lives on places, so a guarded write must write places first.
  if p_expect_updated_at is not null
     and (jsonb_typeof(p_parts -> 'places') is distinct from 'object' or p_parts -> 'places' = '{}'::jsonb) then
    raise exception 'place_write: an expected updated_at needs a places part' using errcode = '22023';
  end if;

  -- places first (its row decides whether anything is written), then the 1:1
  -- tables, Google last: the order writePlace always used.
  foreach v_table in array array['places', 'place_foursquare', 'place_enrichment', 'place_settings', 'place_google'] loop
    v_part := p_parts -> v_table;
    if v_part is null or jsonb_typeof(v_part) <> 'object' or v_part = '{}'::jsonb then
      continue;
    end if;
    v_key := case when v_table = 'places' then 'id' else 'place_id' end;

    select string_agg(format('%I = r.%I', a.attname, a.attname), ', '), count(*)
      into v_sets, v_have
      from jsonb_object_keys(v_part) k
      join pg_attribute a
        on a.attrelid = format('public.%I', v_table)::regclass
       and a.attname = k and a.attnum > 0 and not a.attisdropped;
    select count(*) into v_want from jsonb_object_keys(v_part);
    if v_have <> v_want then
      raise exception 'place_write: unknown column for %', v_table using errcode = '22023';
    end if;

    if v_table = 'places' and p_expect_updated_at is not null then
      execute format(
        'update public.places t set %s from jsonb_populate_record(null::public.places, $1) r where t.id = $2 and t.updated_at = $3',
        v_sets
      ) using v_part, p_id, p_expect_updated_at;
    else
      execute format(
        'update public.%I t set %s from jsonb_populate_record(null::public.%I, $1) r where t.%I = $2',
        v_table, v_sets, v_table, v_key
      ) using v_part, p_id;
    end if;
    get diagnostics v_rows = row_count;

    if v_rows = 0 then
      if v_first then
        -- Nothing was written yet: the place moved on, or does not exist.
        if p_expect_updated_at is not null and exists (select 1 from public.places where id = p_id) then
          return jsonb_build_object('ok', false, 'code', 'stale');
        end if;
        return jsonb_build_object('ok', false, 'code', 'no_row');
      end if;
      -- A written part and a missing row: undo the whole write.
      raise exception 'place_write: no % row for %', v_table, p_id using errcode = 'P0002';
    end if;
    v_first := false;
  end loop;

  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.place_write(uuid, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.place_write(uuid, jsonb, timestamptz) to service_role;
