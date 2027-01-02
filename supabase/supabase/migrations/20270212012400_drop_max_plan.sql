-- MESITA-8252: Premier is one plan. Drops what only the retired Max plan
-- (tier 2) used: the Pro to Max upgrade functions, its stored price, its
-- upgrade columns, and its branch in the rank. Production held no Max day,
-- purchase, payment or Stripe Price (counted 2027-01-02). The functions that
-- called these left main in MESITA-8246. Every check below refuses the
-- migration if a tier 2 row exists.

begin;

set local lock_timeout = '5s';

-- 1. The Pro to Max upgrade.
drop function public.premier_upgrade_quote(uuid, integer, integer);

-- 2. Settling: every purchase adds its year.
create or replace function public.premier_refill_settle(p_purchase_id uuid, p_payment_intent text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v public.premier_refill_purchases;
  r jsonb;
  v_end timestamptz;
begin
  select * into v from public.premier_refill_purchases where id = p_purchase_id for update;
  if not found then
    raise exception 'premier_refill_settle: no purchase %', p_purchase_id using errcode = 'P0002';
  end if;

  if v.status in ('granted', 'refunded', 'refund_needed', 'expired', 'disputed') then
    return jsonb_build_object('outcome', v.status, 'replayed', true, 'ends_at', v.ends_at, 'code', v.refusal_code);
  end if;
  if v.status = 'paid' and v.refusal_code is not null then
    return jsonb_build_object('outcome', 'refused', 'replayed', true, 'code', v.refusal_code);
  end if;

  if v.status = 'open' then
    update public.premier_refill_purchases
       set status = 'paid', paid_at = now(), updated_at = now(),
           stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id)
     where id = v.id and status = 'open';
  end if;

  r := public.premier_add_days(v.place_id, v.tier, v.days, 'purchase',
                               coalesce(v.consumer_id::text, 'guest'), 'purchase:' || v.id::text);

  if r ->> 'result' = 'ok' then
    v_end := (r ->> 'ends_at_2x')::timestamptz;
    update public.premier_refill_purchases
       set status = 'granted', ends_at = coalesce(v_end, now()), updated_at = now()
     where id = v.id and status = 'paid';
    return jsonb_build_object('outcome', 'granted', 'replayed', coalesce((r ->> 'replayed')::boolean, false),
                              'ends_at', coalesce(v_end, now()));
  end if;

  update public.premier_refill_purchases
     set refusal_code = coalesce(r ->> 'code', 'refused'), updated_at = now()
   where id = v.id and status = 'paid';
  return jsonb_build_object('outcome', 'refused', 'replayed', false, 'code', coalesce(r ->> 'code', 'refused'));
end;
$function$;

drop function public.premier_upgrade_apply(uuid, text, integer);

-- 3. The days: one tier, queued in grant order.
create or replace function public.premier_refill_ends(p_place_id uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select jsonb_build_object('ends_at_2x', max(ends_at))
    from public.place_manual_premier
   where place_id = p_place_id and ends_at > now() and ends_at > starts_at;
$function$;

create or replace function public.premier_restack(p_place_id uuid, p_new_id uuid, p_new_len interval)
 returns void
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  r record;
  v_ids uuid[] := '{}';
  v_starts timestamptz[] := '{}';
  v_ends timestamptz[] := '{}';
  v_cursor timestamptz := now();
  v_len interval;
  v_start timestamptz;
  i integer;
begin
  for r in
    select id, starts_at, ends_at
      from public.place_manual_premier
     where place_id = p_place_id
       and (id = p_new_id or (ends_at > now() and ends_at > starts_at))
     order by created_at, id
  loop
    v_len := case when r.id = p_new_id then p_new_len
                  else r.ends_at - greatest(r.starts_at, now()) end;
    v_start := case when cardinality(v_ids) = 0 and r.id is distinct from p_new_id and r.starts_at <= now()
                    then r.starts_at else v_cursor end;
    v_ids := v_ids || r.id;
    v_starts := v_starts || v_start;
    v_ends := v_ends || (v_cursor + v_len);
    v_cursor := v_cursor + v_len;
  end loop;

  update public.place_manual_premier set ends_at = starts_at where id = any(v_ids);
  for i in 1 .. cardinality(v_ids) loop
    update public.place_manual_premier
       set starts_at = v_starts[i], ends_at = v_ends[i], updated_at = now()
     where id = v_ids[i];
  end loop;
end;
$function$;

create or replace function public.premier_add_days(p_place_id uuid, p_tier smallint, p_days integer, p_source text, p_by text, p_request_id text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_state public.place_state;
  v_queued interval;
  v_id uuid;
begin
  if p_tier is distinct from 1 then
    return jsonb_build_object('result', 'refused', 'code', 'tier_invalid');
  end if;
  if p_days is null or p_days not between 1 and 366 then
    return jsonb_build_object('result', 'refused', 'code', 'days_invalid');
  end if;
  if p_source is null or p_source not in ('admin', 'purchase') then
    raise exception 'premier_add_days: source must be admin or purchase, got %', p_source using errcode = 'P0001';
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
  perform public.place_premier_recompute(p_place_id);

  return jsonb_build_object('result', 'ok', 'replayed', false) || public.premier_refill_ends(p_place_id);
end;
$function$;

-- 4. The check before a sale: new, or a renewal. No upgrade to allow.
drop function public.premier_refill_check(uuid, smallint, integer, boolean);
create function public.premier_refill_check(p_place_id uuid, p_tier smallint, p_days integer)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_state public.place_state;
  v_level smallint;
  v_name text;
  v_queued interval;
  v_tail timestamptz;
  v_code text;
begin
  if p_tier is distinct from 1 then
    return jsonb_build_object('result', 'refused', 'code', 'tier_invalid');
  end if;
  if p_days is null or p_days not between 1 and 366 then
    return jsonb_build_object('result', 'refused', 'code', 'days_invalid');
  end if;

  select p.status, p.premier_tier, p.name into v_state, v_level, v_name
    from public.places p
   where p.id = p_place_id;
  if not found then
    return jsonb_build_object('result', 'refused', 'code', 'not_found');
  end if;

  select coalesce(sum(ends_at - greatest(starts_at, now())), interval '0'), max(ends_at)
    into v_queued, v_tail
    from public.place_manual_premier
   where place_id = p_place_id and ends_at > now() and ends_at > starts_at;

  v_code := case
    when v_state = 'archived' then 'archived'
    when v_state = 'paused' then 'unlisted'
    when v_queued + make_interval(days => p_days) > interval '731 days' then 'cap_reached'
  end;

  return jsonb_build_object(
    'result', case when v_code is null then 'ok' else 'refused' end,
    'kind', case when v_tail is null then 'new' else 'renew' end,
    'level', coalesce(v_level, 0),
    'name', v_name,
    'already', coalesce(v_level, 0) >= p_tier,
    'until', greatest(coalesce(v_tail, now()), now()) + make_interval(days => p_days))
    || case when v_code is null then '{}'::jsonb else jsonb_build_object('code', v_code) end;
end;
$function$;
revoke all on function public.premier_refill_check(uuid, smallint, integer) from public, anon, authenticated;
grant execute on function public.premier_refill_check(uuid, smallint, integer) to service_role;

-- 5. The rank reads one Premier factor (`premier1`). Only these lines of the
-- two functions change, so each is rebuilt from its own text; a text that is
-- not what this migration expects stops it.
do $rank$
declare
  v_fn regprocedure;
  v_def text;
  v_old text;
  v_new text;
begin
  foreach v_fn in array array[
    'public.catalog_rank_lanes(double precision, double precision, text[], text[], boolean, jsonb)'::regprocedure,
    'public.map_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, jsonb, integer)'::regprocedure
  ] loop
    v_def := pg_get_functiondef(v_fn);
    for v_old, v_new in
      values
        (E'  v_premier_2 double precision := (p_config ->> ''premier2'')::double precision;\n', ''),
        ('(case g.tier when 2 then v_premier_2 when 1 then v_premier_1 else 1 end)', '(case g.tier when 1 then v_premier_1 else 1 end)'),
        ('where i.tier in (1, 2)', 'where i.tier = 1')
    loop
      if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
        raise exception '%: expected exactly one of: %', v_fn, v_old;
      end if;
      v_def := replace(v_def, v_old, v_new);
    end loop;
    execute v_def;
  end loop;
end;
$rank$;

-- 6. Max's stored price.
alter table public.platform_prices
  drop constraint platform_prices_one_price_check,
  drop constraint platform_prices_premier_max_cents_check,
  drop column premier_max_cents,
  add constraint platform_prices_one_price_check check (
    place_create_cents - 'default' = '{}'::jsonb
    and premier_pro_cents - 'default' = '{}'::jsonb);
alter table public.platform_stripe_prices
  drop constraint platform_stripe_prices_price_key_check,
  add constraint platform_stripe_prices_price_key_check check (price_key in ('place_create_cents', 'premier_pro_cents'));

-- 7. The upgrade's columns, and tier 1 as the one tier.
alter table public.place_manual_premier
  drop constraint place_manual_premier_upgrade_check,
  drop constraint place_manual_premier_tier_check,
  drop column upgraded_at,
  drop column upgrade_request_id,
  add constraint place_manual_premier_tier_check check (tier = 1);
alter table public.premier_refill_purchases
  drop constraint premier_refill_purchases_kind_check,
  drop constraint premier_refill_purchases_tier_check,
  add constraint premier_refill_purchases_kind_check check (kind in ('new', 'renew')),
  add constraint premier_refill_purchases_tier_check check (tier = 1);
alter table public.place_creation_payments
  drop constraint place_creation_payments_plan_tier_check,
  add constraint place_creation_payments_plan_tier_check check (plan_tier in (0, 1));
alter table public.places
  drop constraint places_premier_tier_check,
  add constraint places_premier_tier_check check (premier_tier between 0 and 1);

-- 8. The comments that named a second plan.
comment on column public.places.premier_tier is
  'Premier level: 0 none, 1 Premier. Written only by place_premier_recompute, from place_manual_premier.';
comment on table public.place_manual_premier is
  'Premier years: prepaid days lifting a place (tier 1, the one plan). One row per grant, in grant order, back to back from now. Never deleted: ended = ends_at <= now(), zero-length = ended while queued. Written only by premier_add_days and premier_restack. EF-only.';
comment on column public.premier_refill_purchases.kind is
  'new = a year on a place with no days left; renew = a year queued behind the days left. Rows from before 2026-12 read new.';
comment on column public.place_creation_payments.plan_tier is
  'The Premier plan bought in the same payment: 0 none, 1 Premier (one year).';
comment on table public.platform_prices is
  'The prices Pato sets on Admin > Pricing, in US cents, one price per product for every country ({"default": N}; platform_prices_one_price_check): adding a place, and a year of Premier (column premier_pro_cents, the one plan). One row. Written only by admin-pricing-save; read by every door that charges. RLS on, no policy: Edge Functions only.';
comment on function public.map_rank_lanes(double precision, double precision, double precision, double precision, double precision, double precision, double precision, text[], text[], boolean, jsonb, integer) is
  'The Map''s rank (MESITA-6206): catalog_rank_lanes'' bbox variant, no Proximity, the Radius gate, ties by id. Answers each lane''s first p_limit ids, their Premier ids and where each kept place sits.';

commit;
