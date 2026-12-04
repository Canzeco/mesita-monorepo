-- MESITA-5454 8f (MESITA-5519): the conventions on what stays.
--
-- 1. The 25-argument catalog_rank_lanes goes: the Catalog calls the
--    p_config overload since MESITA-5517 (#5428, live).
-- 2. A state change that can be refused answers jsonb {ok, code}. The seven
--    that answered a text code or a boolean are recreated with that answer;
--    every caller reads it through readOutcome since MESITA-5518 (#5429,
--    live), which takes both shapes. Bodies otherwise unchanged; grants stay
--    service_role only.
-- 3. Every function pins its search_path (security advisor
--    function_search_path_mutable).
-- 4. EXECUTE for service_role only: currency_for_country and
--    place_country_from_address lose their anon / authenticated grant (no
--    client calls them). is_super_admin and place_family_keys keep theirs.
-- 5. Functions that read or write a table run as security definer, like the
--    rest. Pure helpers that read no table stay invoker, so the planner can
--    still inline them.

-- ━━━ 1 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- contract-drop-ok: unused the name stays: the six-argument catalog_rank_lanes (p_config) is what the Catalog calls
drop function public.catalog_rank_lanes(double precision, double precision, double precision, double precision,
  double precision, double precision, double precision, double precision, double precision, double precision,
  double precision, double precision, double precision, double precision, text[], text[], boolean,
  double precision, double precision, double precision, double precision, double precision, double precision,
  double precision, double precision);

-- ━━━ 2 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- contract-drop-ok: unused the name stays: recreated below with a jsonb answer, read by readOutcome
drop function public.admin_repick_family_keys(uuid, text[], text[], text, uuid, text);
create function public.admin_repick_family_keys(p_place uuid, p_before text[], p_after text[], p_run_id text, p_actor uuid, p_source text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_current text[];
  v_sources jsonb;
  v_state public.content_state;
begin
  if p_source is null or p_source not in ('repick-families', 'repick-families-agent') then
    raise exception 'admin_repick_family_keys: unknown source %', p_source using errcode = '22023';
  end if;
  if p_after is null or cardinality(p_after) = 0 then
    raise exception 'admin_repick_family_keys: after must be a non-empty list' using errcode = '22023';
  end if;
  if p_run_id is null or btrim(p_run_id) = '' then
    raise exception 'admin_repick_family_keys: run_id is required' using errcode = '22023';
  end if;

  select p.family_keys, e.enrichment_sources, p.content_status
    into v_current, v_sources, v_state
    from public.places p
    join public.place_enrichment e on e.place_id = p.id
   where p.id = p_place
     for update of p;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'missing');
  end if;

  if jsonb_typeof(v_sources -> 'operator_fields') = 'array'
     and (v_sources -> 'operator_fields') ? 'family_keys' then
    return jsonb_build_object('ok', false, 'code', 'owned');
  end if;
  if v_state = 'generating' then
    return jsonb_build_object('ok', false, 'code', 'generating');
  end if;
  if v_current is distinct from p_before then
    return jsonb_build_object('ok', false, 'code', 'stale');
  end if;

  update public.places set family_keys = p_after where id = p_place;

  insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
  values (
    'edit', 'succeeded', p_place, p_actor, p_source,
    jsonb_build_object('run_id', p_run_id, 'before', to_jsonb(p_before), 'after', to_jsonb(p_after))
  );

  return jsonb_build_object('ok', true, 'code', 'written');
end;
$function$;

-- contract-drop-ok: unused the name stays: recreated below with a jsonb answer, read by readOutcome
drop function public.consumer_instagram_prove(text, text, integer, boolean);
create function public.consumer_instagram_prove(p_code text, p_handle text, p_followers integer default null, p_private boolean default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_consumer uuid;
  v_claim public.consumer_instagram_claims;
begin
  -- MESITA-5455: p_followers and p_private stay in the signature and are
  -- not read.
  perform pg_advisory_xact_lock(hashtextextended('instagram_handle:' || p_handle, 0));
  select consumer_id into v_consumer from public.consumer_instagram_claims where code = p_code;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'unknown');
  end if;
  -- The guest row first, as a handle change takes them.
  perform 1 from public.consumers where id = v_consumer for update;
  select * into v_claim from public.consumer_instagram_claims where code = p_code for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'unknown');
  end if;
  if v_claim.created_at < now() - interval '15 minutes' then
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  if v_claim.handle <> p_handle then
    update public.consumer_instagram_claims set failed_reason = 'wrong_account' where code = p_code;
    return jsonb_build_object('ok', false, 'code', 'wrong_account');
  end if;

  -- Whoever else saved this handle loses it, and with it the yes to copy
  -- its photo and any copy already made (MESITA-5233).
  update public.consumers c
     set avatar_url = null
    from public.consumer_instagram o
   where o.consumer_id = c.id
     and o.instagram_handle = p_handle
     and o.consumer_id <> v_consumer
     and c.avatar_url ilike '%/consumer-avatars/' || c.id::text || '/instagram-%';
  update public.consumer_instagram
     set instagram_handle = null,
         instagram_verified_at = null,
         instagram_handle_shown = null,
         instagram_followers_count = null,
         instagram_synced_at = null,
         use_instagram_photo = false
   where instagram_handle = p_handle
     and consumer_id <> v_consumer;

  update public.consumer_instagram i
     set instagram_proved_at = now()
    from public.consumers c
   where i.consumer_id = v_consumer
     and c.id = i.consumer_id
     and i.instagram_handle = p_handle
     and c.deleted_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'unknown');
  end if;
  delete from public.consumer_instagram_claims where code = p_code;
  return jsonb_build_object('ok', true, 'code', 'verified');
end;
$function$;

-- contract-drop-ok: unused the name stays: recreated below with a jsonb answer, read by readOutcome
drop function public.place_take_verification_send(uuid, uuid, text);
create function public.place_take_verification_send(p_place_id uuid, p_consumer_id uuid, p_channel text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_place integer;
  v_guest integer;
begin
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  select count(*) into v_place from public.place_verification_sends
   where place_id = p_place_id and sent_at > now() - interval '24 hours';
  if v_place >= 3 then
    return jsonb_build_object('ok', false, 'code', 'place_limit');
  end if;
  select count(*) into v_guest from public.place_verification_sends
   where consumer_id = p_consumer_id and sent_at > now() - interval '24 hours';
  if v_guest >= 5 then
    return jsonb_build_object('ok', false, 'code', 'guest_limit');
  end if;
  insert into public.place_verification_sends (place_id, consumer_id, channel)
  values (p_place_id, p_consumer_id, p_channel);
  return jsonb_build_object('ok', true, 'code', 'ok');
end;
$function$;

-- contract-drop-ok: unused the name stays: recreated below with a jsonb answer, read by readOutcome
drop function public.business_search_take(uuid, integer);
create function public.business_search_take(p_account_id uuid, p_cap integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_used integer;
begin
  if p_cap is null or p_cap < 1 then
    raise exception 'business_search_take: cap must be positive (%)', p_cap;
  end if;
  perform pg_advisory_xact_lock(hashtext('business_search:' || p_account_id::text));
  delete from public.business_search_attempts
   where account_id = p_account_id and at < now() - interval '1 day';
  select count(*) into v_used from public.business_search_attempts where account_id = p_account_id;
  if v_used >= p_cap then
    return jsonb_build_object('ok', false, 'code', 'cap_reached');
  end if;
  insert into public.business_search_attempts (account_id) values (p_account_id);
  return jsonb_build_object('ok', true, 'code', 'ok');
end;
$function$;

-- contract-drop-ok: unused the name stays: recreated below with a jsonb answer, read by readOutcome
drop function public.place_create_ip_take(text, integer);
create function public.place_create_ip_take(p_ip text, p_limit integer)
returns jsonb
language sql
security definer
set search_path = public
as $function$
  insert into public.place_create_ip_hits as h (ip, hour, count)
  values (p_ip, date_trunc('hour', now()), 1)
  on conflict (ip, hour) do update set count = h.count + 1
  returning jsonb_build_object('ok', count <= p_limit,
                               'code', case when count <= p_limit then 'ok' else 'rate_limited' end);
$function$;

-- contract-drop-ok: unused the name stays: recreated below with a jsonb answer, read by readOutcome
drop function public.place_transfer_owner(uuid, uuid);
create function public.place_transfer_owner(p_place_id uuid, p_to_manager_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
begin
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  if not exists (
    select 1 from public.place_members
     where id = p_to_manager_id and place_id = p_place_id and role = 'editor'
       and revoked_at is null and expires_at > now()
  ) then
    return jsonb_build_object('ok', false, 'code', 'not_an_editor');
  end if;
  update public.place_members set role = 'editor', updated_at = now()
   where place_id = p_place_id and role = 'owner' and revoked_at is null;
  update public.place_members set role = 'owner', updated_at = now()
   where id = p_to_manager_id;
  return jsonb_build_object('ok', true, 'code', 'ok');
end;
$function$;

-- contract-drop-ok: unused the name stays: recreated below with a jsonb answer, read by readOutcome
drop function public.wallet_gift_link_guard(text, integer, boolean);
create function public.wallet_gift_link_guard(p_bucket text, p_max integer, p_miss boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_misses integer;
begin
  if p_bucket is null or p_max is null then
    raise exception 'wallet_gift_link_guard: bucket and max are required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('gift-link:' || p_bucket, 0));
  if p_miss then
    insert into public.wallet_gift_link_misses (bucket) values (p_bucket);
    delete from public.wallet_gift_link_misses where bucket = p_bucket and tried_at < now() - interval '1 day';
    return jsonb_build_object('ok', true, 'code', 'recorded');
  end if;
  select count(*)::integer into v_misses from public.wallet_gift_link_misses
   where bucket = p_bucket and tried_at > now() - interval '1 hour';
  if v_misses >= p_max then
    return jsonb_build_object('ok', false, 'code', 'too_many_misses');
  end if;
  return jsonb_build_object('ok', true, 'code', 'ok');
end;
$function$;

do $grants$
declare
  f regprocedure;
begin
  foreach f in array array[
    'public.admin_repick_family_keys(uuid,text[],text[],text,uuid,text)'::regprocedure,
    'public.consumer_instagram_prove(text,text,integer,boolean)'::regprocedure,
    'public.place_take_verification_send(uuid,uuid,text)'::regprocedure,
    'public.business_search_take(uuid,integer)'::regprocedure,
    'public.place_create_ip_take(text,integer)'::regprocedure,
    'public.place_transfer_owner(uuid,uuid)'::regprocedure,
    'public.wallet_gift_link_guard(text,integer,boolean)'::regprocedure,
    -- 4: no client calls these.
    'public.currency_for_country(text)'::regprocedure,
    'public.place_country_from_address(jsonb)'::regprocedure
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $grants$;

-- ━━━ 3 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
alter function public.consumer_social_level(public.consumers) set search_path = public;
alter function public.currency_for_country(text) set search_path = public;
alter function public.discovery_foursquare_boost(double precision, double precision, double precision) set search_path = public;
alter function public.discovery_growth_weight(double precision, double precision, text) set search_path = public;
alter function public.place_activity_visible(public.consumers) set search_path = public;
alter function public.place_country_from_address(jsonb) set search_path = public;
alter function public.place_shown_handle(public.consumers) set search_path = public;

-- ━━━ 5 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
alter function public.deep_knn(text, integer, double precision, boolean) security definer;
alter function public.discovery_growth_bases(boolean, text[], timestamptz) security definer;
alter function public.place_create_open(uuid, text, text, integer, boolean, integer) security definer;
alter function public.place_views_events(uuid) security definer;
alter function public.reservation_write(uuid, jsonb, jsonb, jsonb, jsonb) security definer;
alter function public.wallet_balance(uuid, uuid, text, boolean, timestamptz) security definer;
alter function public.wallet_balances(uuid, boolean, timestamptz) security definer;
alter function public.wallet_lock(uuid, uuid) security definer;
alter function public.pay_bill_lock(uuid) security definer;
