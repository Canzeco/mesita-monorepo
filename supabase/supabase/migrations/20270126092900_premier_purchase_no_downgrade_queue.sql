-- MESITA-5893 — a paid Pro year is never queued behind Max.
--
-- A Pro renewal and a Pro to Max upgrade for the same place could both be
-- paid. Both settle under the place lock (premier_add_days and
-- premier_upgrade_apply take pg_advisory_xact_lock on the place), so they
-- never interleave, but the order decided what was written:
--
--   renewal first   the upgrade then finds more Pro days than it was quoted
--                   for and is refused quote_stale (refunded). Right.
--   upgrade first   every Pro row became Max, and the renewal then queued a
--                   paid year of Pro behind Max: the guest paid for a plan
--                   below the one the place already holds. Wrong.
--
-- premier_refill_check already refuses to sell Pro while Max days are left
-- (downgrade). premier_add_days now says the same for a purchase, so the
-- settle refuses the late renewal with code downgrade and the purchase is
-- refunded like any other refusal. Mesita's own grants (admin, code) are
-- unchanged: a hand-given Pro year behind Max stays possible.
--
-- The order inside premier_add_days: lock → replay → place → archived →
-- unlisted → downgrade (purchase only) → cap. A replay of a purchase that
-- was granted before this rule still answers ok.
--
-- Replaces the body from 20270126090500 with that one check added; same
-- signature, so callers and grants are unchanged. No row is touched.

create or replace function public.premier_add_days(p_place_id uuid, p_tier smallint, p_days integer, p_source text, p_by text, p_request_id text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_state public.place_state;
  v_queued interval;
  v_id uuid;
begin
  if p_tier is null or p_tier not between 1 and 2 then
    return jsonb_build_object('result', 'refused', 'code', 'tier_invalid');
  end if;
  if p_days is null or p_days not between 1 and 366 then
    return jsonb_build_object('result', 'refused', 'code', 'days_invalid');
  end if;
  if p_source is null or p_source not in ('admin', 'code', 'purchase') then
    raise exception 'premier_add_days: source must be admin, code or purchase, got %', p_source using errcode = 'P0001';
  end if;
  if p_request_id is null or p_request_id = '' then
    raise exception 'premier_add_days: request_id is required' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_place_id::text));

  if exists (select 1 from public.place_manual_premier
              where place_id = p_place_id and request_id = p_request_id) then
    return jsonb_build_object('result', 'ok', 'replayed', true) || public.premier_refill_ends(p_place_id);
  end if;

  select status into v_state from public.places where id = p_place_id;
  if not found then
    return jsonb_build_object('result', 'refused', 'code', 'not_found');
  end if;
  if v_state = 'archived' then
    return jsonb_build_object('result', 'refused', 'code', 'archived');
  end if;
  if v_state = 'paused' then
    return jsonb_build_object('result', 'refused', 'code', 'unlisted');
  end if;

  -- MESITA-5893: a paid Pro year never queues behind Max days.
  if p_source = 'purchase' and p_tier = 1 and exists (
       select 1 from public.place_manual_premier
        where place_id = p_place_id and tier = 2 and ends_at > now() and ends_at > starts_at) then
    return jsonb_build_object('result', 'refused', 'code', 'downgrade');
  end if;

  select coalesce(sum(ends_at - greatest(starts_at, now())), interval '0')
    into v_queued
    from public.place_manual_premier
   where place_id = p_place_id and ends_at > now() and ends_at > starts_at;
  if v_queued + make_interval(days => p_days) > interval '731 days' then
    return jsonb_build_object('result', 'refused', 'code', 'cap_reached');
  end if;

  perform set_config('mesita.premier_batch', 'on', true);

  -- created_at is the grant order; clock time keeps two adds in one
  -- transaction in the order they were made.
  insert into public.place_manual_premier (place_id, tier, starts_at, ends_at, source, granted_by, request_id, created_at)
  values (p_place_id, p_tier, now(), now(), p_source, p_by, p_request_id, clock_timestamp())
  returning id into v_id;

  perform public.premier_restack(p_place_id, v_id, make_interval(days => p_days));

  perform set_config('mesita.premier_batch', 'off', true);
  perform public.place_boost_recompute(p_place_id);

  return jsonb_build_object('result', 'ok', 'replayed', false) || public.premier_refill_ends(p_place_id);
end;
$function$;

revoke all on function public.premier_add_days(uuid, smallint, integer, text, text, text) from public;
revoke execute on function public.premier_add_days(uuid, smallint, integer, text, text, text) from anon, authenticated;
grant execute on function public.premier_add_days(uuid, smallint, integer, text, text, text) to service_role;
