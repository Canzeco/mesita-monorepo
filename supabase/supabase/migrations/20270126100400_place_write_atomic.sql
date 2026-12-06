-- MESITA-6184 — three place writes that commit whole or not at all.
--
--   place_write(p_id, p_parts)                one update across places and its 1:1 tables
--   place_operator_fields_apply(...)          one owner mark/clear of operator_fields
--   place_enrichment_pins_merge(...)          one merge of business pins
--
-- writePlace used to update `places` and then each 1:1 table with its own call,
-- so a failure in the third left the first two written; and the operator-field
-- and pin writers each read the whole enrichment_sources blob and wrote it
-- back, so two concurrent writes dropped each other's keys. Each is now one
-- statement block in one transaction, and the two enrichment writers touch
-- only their own key under a row lock.
--
-- Additive and idempotent: three new functions (create or replace), no table,
-- column or row is touched. Service role only; the Edge Functions call them.

create or replace function public.place_write(p_id uuid, p_parts jsonb)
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

    execute format(
      'update public.%I t set %s from jsonb_populate_record(null::public.%I, $1) r where t.%I = $2',
      v_table, v_sets, v_table, v_key
    ) using v_part, p_id;
    get diagnostics v_rows = row_count;

    if v_rows = 0 then
      if v_first then
        -- Nothing was written yet: the place does not exist.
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

revoke all on function public.place_write(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.place_write(uuid, jsonb) to service_role;

create or replace function public.place_operator_fields_apply(p_place uuid, p_mark text[], p_clear text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_sources jsonb;
  v_before text[];
  v_before_canon text[];
  v_after text[];
  v_field text;
begin
  select coalesce(enrichment_sources, '{}'::jsonb) into v_sources
    from public.place_enrichment where place_id = p_place for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'missing');
  end if;

  v_before := case when jsonb_typeof(v_sources -> 'operator_fields') = 'array'
    then array(select jsonb_array_elements_text(v_sources -> 'operator_fields')) else '{}'::text[] end;
  v_before_canon := '{}'::text[];
  v_after := '{}'::text[];
  -- Canonical order; a mark wins over a clear for a field in both.
  foreach v_field in array array['name', 'description', 'tags', 'family_keys', 'photos'] loop
    if v_field = any (v_before) then
      v_before_canon := v_before_canon || v_field;
    end if;
    if v_field = any (coalesce(p_mark, '{}'::text[]))
       or (v_field = any (v_before) and not v_field = any (coalesce(p_clear, '{}'::text[]))) then
      v_after := v_after || v_field;
    end if;
  end loop;

  if v_after is distinct from v_before_canon then
    update public.place_enrichment
       set enrichment_sources = case
         when cardinality(v_after) = 0 then v_sources - 'operator_fields'
         else jsonb_set(v_sources, '{operator_fields}', to_jsonb(v_after))
       end
     where place_id = p_place;
  end if;
  return jsonb_build_object('ok', true, 'fields', to_jsonb(v_after));
end;
$function$;

revoke all on function public.place_operator_fields_apply(uuid, text[], text[]) from public, anon, authenticated;
grant execute on function public.place_operator_fields_apply(uuid, text[], text[]) to service_role;

create or replace function public.place_enrichment_pins_merge(p_place uuid, p_pins jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_sources jsonb;
begin
  if p_pins is null or jsonb_typeof(p_pins) <> 'object' then
    raise exception 'place_enrichment_pins_merge: pins must be an object' using errcode = '22023';
  end if;
  select coalesce(enrichment_sources, '{}'::jsonb) into v_sources
    from public.place_enrichment where place_id = p_place for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'missing');
  end if;
  update public.place_enrichment
     set enrichment_sources = jsonb_set(
       v_sources, '{pins}',
       case when jsonb_typeof(v_sources -> 'pins') = 'object' then v_sources -> 'pins' else '{}'::jsonb end || p_pins
     )
   where place_id = p_place;
  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.place_enrichment_pins_merge(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.place_enrichment_pins_merge(uuid, jsonb) to service_role;
