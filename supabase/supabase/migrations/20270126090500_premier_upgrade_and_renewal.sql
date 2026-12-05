-- MESITA-5677 — Premier: Pro to Max for the difference, and one renewal
-- queued behind a running year (Pato, 2026-12-04, Genesis H2 and H3).
--
-- Upgrades only go up: no plan to Pro, no plan to Max, Pro to Max. Pro to
-- Max charges the difference for the time left and the end date does not
-- move. A yearly plan renews as a new purchase.
--
--   premier_upgrade_quote   what a Pro to Max upgrade costs now (a read)
--   premier_upgrade_apply   the place's Pro days become Max days, in place
--   premier_refill_check    names the purchase (new, upgrade, renew) and
--                           refuses Pro while Max days are left (downgrade);
--                           an upgrade passes only for a caller that sells it
--                           as one (p_upgrade_ok), else upgrade_needed
--   premier_add_days        the queue cap rises from 366 to 731 days
--   premier_refill_settle   an upgrade purchase settles through
--                           premier_upgrade_apply, never as a second pack
--
-- Additive: two nullable columns and one defaulted column; no row is
-- rewritten. Before this, Max over Pro was a full-price pack stacked ahead of
-- the Pro days, which pushed the end date out; nothing was prorated.

-- ── Columns ──────────────────────────────────────────────────────────────
alter table public.place_manual_premier
  add column if not exists upgraded_at timestamptz,
  add column if not exists upgrade_request_id text;

alter table public.place_manual_premier drop constraint if exists place_manual_premier_upgrade_check;
alter table public.place_manual_premier
  add constraint place_manual_premier_upgrade_check check (
    (upgraded_at is null) = (upgrade_request_id is null)
    and (upgrade_request_id is null or (upgrade_request_id <> '' and tier = 2)));

comment on column public.place_manual_premier.upgraded_at is
  'MESITA-5677: when premier_upgrade_apply turned this Pro row into Max. The row was tier 1 before this instant; its start and end did not move.';
comment on column public.place_manual_premier.upgrade_request_id is
  'MESITA-5677: the replay key of that upgrade. A second premier_upgrade_apply for the place with the same key answers replayed and changes nothing.';

alter table public.premier_refill_purchases
  add column if not exists kind text not null default 'new';

alter table public.premier_refill_purchases drop constraint if exists premier_refill_purchases_kind_check;
alter table public.premier_refill_purchases
  add constraint premier_refill_purchases_kind_check check (
    kind in ('new', 'upgrade', 'renew') and (kind <> 'upgrade' or tier = 2));

-- An upgrade stores the Pro days it turned into Max: up to a year and one
-- renewal. A pack is still at most 366 days (premier_add_days).
alter table public.premier_refill_purchases drop constraint if exists premier_refill_purchases_days_check;
alter table public.premier_refill_purchases
  add constraint premier_refill_purchases_days_check check (days between 1 and 731);

comment on column public.premier_refill_purchases.kind is
  'MESITA-5677: new = a pack on a place with no days of that plan; renew = a pack queued behind days of the same plan; upgrade = Pro to Max for the difference (tier 2; days = the Pro days turned into Max; no days are added and the end does not move). Rows from before 2026-12 read new.';

-- ── The price of Pro to Max ──────────────────────────────────────────────
-- The Pro time left is every running or queued Pro row. The amount is
-- (Max price − Pro price) × days left ÷ 365 in integer cents, rounded half
-- up; a started day counts as a day. Never above the full difference for
-- each Pro row left (a row is one pack or one grant), never below 50 cents,
-- Stripe's minimum charge in USD. The two prices come from the server
-- (_shared/premier/premier-purchase.ts): SQL holds no price.
-- Returns { result: "ok", days_left, ends_at, amount_cents } (ends_at is the
-- place's end date, the same before and after the upgrade) or { result:
-- "refused", code }: not_found · archived · unlisted · no_pro. Raises on
-- prices that are not 0 < Pro < Max.
create or replace function public.premier_upgrade_quote(p_place_id uuid, p_pro_cents integer, p_max_cents integer)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare
  v_state public.place_state;
  v_left interval;
  v_rows integer;
  v_end timestamptz;
  v_days integer;
  v_diff integer;
  v_amount bigint;
begin
  if p_pro_cents is null or p_max_cents is null or p_pro_cents <= 0 or p_max_cents <= p_pro_cents then
    raise exception 'premier_upgrade_quote: prices must be 0 < pro < max, got % and %', p_pro_cents, p_max_cents
      using errcode = '22023';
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

  select coalesce(sum(ends_at - greatest(starts_at, now())), interval '0'), count(*)::integer, max(ends_at)
    into v_left, v_rows, v_end
    from public.place_manual_premier
   where place_id = p_place_id and tier = 1 and ends_at > now() and ends_at > starts_at;
  if v_rows = 0 then
    return jsonb_build_object('result', 'refused', 'code', 'no_pro');
  end if;

  v_days := ceil(extract(epoch from v_left) / 86400)::integer;
  v_diff := p_max_cents - p_pro_cents;
  v_amount := round(v_diff::numeric * v_days / 365)::bigint;
  v_amount := least(v_amount, v_diff::bigint * v_rows);
  v_amount := greatest(v_amount, 50);

  return jsonb_build_object(
    'result', 'ok',
    'days_left', v_days,
    'ends_at', v_end,
    'amount_cents', v_amount);
end;
$function$;

-- ── Pro days become Max days ─────────────────────────────────────────────
-- Every running or queued Pro row of the place becomes Max where it stands:
-- no start and no end moves, so the place is Max until the instant it was
-- Pro until. Under the place lock premier_add_days takes, so an upgrade and
-- a pack never interleave, and of two upgrades paid at once the second finds
-- no Pro days and is refused (its payer is refunded). p_paid_days is the Pro
-- days the payer was quoted (the purchase's days): when more Pro days are
-- left now (a renewal landed between the quote and the payment) nothing
-- moves and the answer is quote_stale, refunded like any refusal. Order:
-- lock → replay → place → archived → unlisted → no_pro → quote_stale.
-- Returns { result: "ok", replayed, ends_at_2x, ends_at_5x } or { result:
-- "refused", code }; raises only on a missing request id or paid days.
create or replace function public.premier_upgrade_apply(p_place_id uuid, p_request_id text, p_paid_days integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_state public.place_state;
  v_n integer;
  v_left interval;
begin
  if p_request_id is null or p_request_id = '' then
    raise exception 'premier_upgrade_apply: request_id is required' using errcode = 'P0001';
  end if;
  if p_paid_days is null or p_paid_days < 1 then
    raise exception 'premier_upgrade_apply: paid_days is required, got %', p_paid_days using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_place_id::text));

  if exists (select 1 from public.place_manual_premier
              where place_id = p_place_id and upgrade_request_id = p_request_id) then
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

  select coalesce(sum(ends_at - greatest(starts_at, now())), interval '0'), count(*)::integer
    into v_left, v_n
    from public.place_manual_premier
   where place_id = p_place_id and tier = 1 and ends_at > now() and ends_at > starts_at;
  if v_n = 0 then
    return jsonb_build_object('result', 'refused', 'code', 'no_pro');
  end if;
  if ceil(extract(epoch from v_left) / 86400) > p_paid_days then
    return jsonb_build_object('result', 'refused', 'code', 'quote_stale');
  end if;

  perform set_config('mesita.premier_batch', 'on', true);

  update public.place_manual_premier
     set tier = 2, upgraded_at = now(), upgrade_request_id = p_request_id, updated_at = now()
   where place_id = p_place_id and tier = 1 and ends_at > now() and ends_at > starts_at;
  get diagnostics v_n = row_count;

  perform set_config('mesita.premier_batch', 'off', true);

  if v_n = 0 then
    return jsonb_build_object('result', 'refused', 'code', 'no_pro');
  end if;

  perform public.place_boost_recompute(p_place_id);

  return jsonb_build_object('result', 'ok', 'replayed', false) || public.premier_refill_ends(p_place_id);
end;
$function$;

-- ── The check before a sale ──────────────────────────────────────────────
-- As before, plus `kind`, what this purchase would be:
--   Pro pack  Max days left → refused downgrade · Pro days left → renew · else new
--   Max pack  Pro days left → upgrade · Max days left → renew · else new
-- An upgrade adds no days: the cap does not apply and `until` is the end of
-- the Pro days, unchanged. The cap is 731 queued days: a running year and
-- one renewal behind it; a second renewal is refused cap_reached.
-- p_upgrade_ok: the caller sells an upgrade as one (it charges the quote and
-- stores kind upgrade). A caller that does not pass it sells every purchase
-- as a full pack, so an upgrade is refused upgrade_needed for it: a full-price
-- Max pack is never stacked ahead of Pro days.
drop function if exists public.premier_refill_check(uuid, smallint, integer);
create or replace function public.premier_refill_check(p_place_id uuid, p_tier smallint, p_days integer, p_upgrade_ok boolean default false)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare
  v_state public.place_state;
  v_level smallint;
  v_name text;
  v_queued interval;
  v_tail timestamptz;
  v_pro_tail timestamptz;
  v_max_tail timestamptz;
  v_kind text;
  v_code text;
begin
  if p_tier is null or p_tier not between 1 and 2 then
    return jsonb_build_object('result', 'refused', 'code', 'tier_invalid');
  end if;
  if p_days is null or p_days not between 1 and 366 then
    return jsonb_build_object('result', 'refused', 'code', 'days_invalid');
  end if;

  select p.status, p.boost_tier, p.name into v_state, v_level, v_name
    from public.places p
   where p.id = p_place_id;
  if not found then
    return jsonb_build_object('result', 'refused', 'code', 'not_found');
  end if;

  select coalesce(sum(ends_at - greatest(starts_at, now())), interval '0'),
         max(ends_at) filter (where tier >= p_tier),
         max(ends_at) filter (where tier = 1),
         max(ends_at) filter (where tier = 2)
    into v_queued, v_tail, v_pro_tail, v_max_tail
    from public.place_manual_premier
   where place_id = p_place_id and ends_at > now() and ends_at > starts_at;

  v_kind := case
    when p_tier = 2 and v_pro_tail is not null then 'upgrade'
    when p_tier = 2 and v_max_tail is not null then 'renew'
    when p_tier = 1 and v_pro_tail is not null then 'renew'
    else 'new'
  end;

  v_code := case
    when v_state = 'archived' then 'archived'
    when v_state = 'paused' then 'unlisted'
    when p_tier = 1 and v_max_tail is not null then 'downgrade'
    when v_kind = 'upgrade' and not coalesce(p_upgrade_ok, false) then 'upgrade_needed'
    when v_kind <> 'upgrade' and v_queued + make_interval(days => p_days) > interval '731 days' then 'cap_reached'
  end;

  return jsonb_build_object(
    'result', case when v_code is null then 'ok' else 'refused' end,
    'kind', v_kind,
    'level', coalesce(v_level, 0),
    'name', v_name,
    'already', coalesce(v_level, 0) >= p_tier,
    'until', case when v_kind = 'upgrade' then v_pro_tail
                  else greatest(coalesce(v_tail, now()), now()) + make_interval(days => p_days) end)
    || case when v_code is null then '{}'::jsonb else jsonb_build_object('code', v_code) end;
end;
$function$;

-- ── Add days: the cap is a year and one renewal ──────────────────────────
-- Unchanged but for the cap: 731 queued days, not 366. One add is still at
-- most 366 days.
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

-- ── Settling a paid Checkout ─────────────────────────────────────────────
-- The body is 20270126090300's (a disputed purchase is a replay, MESITA-5672)
-- but for an upgrade purchase: its days are the place's own Pro
-- days turned into Max (premier_upgrade_apply, request id purchase:<id>),
-- never a pack through premier_add_days. A refusal (no Pro days are left:
-- someone else upgraded first, or they ran out while the guest paid) stays
-- paid with its code for the refund, like any other.
create or replace function public.premier_refill_settle(p_purchase_id uuid, p_payment_intent text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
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

  if v.kind = 'upgrade' then
    r := public.premier_upgrade_apply(v.place_id, 'purchase:' || v.id::text, v.days);
  else
    r := public.premier_add_days(v.place_id, v.tier, v.days, 'purchase',
                                 coalesce(v.consumer_id::text, 'guest'), 'purchase:' || v.id::text);
  end if;

  if r ->> 'result' = 'ok' then
    v_end := (r ->> case when v.tier = 2 then 'ends_at_5x' else 'ends_at_2x' end)::timestamptz;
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

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.premier_upgrade_quote(uuid, integer, integer)',
    'public.premier_upgrade_apply(uuid, text, integer)',
    'public.premier_refill_check(uuid, smallint, integer, boolean)',
    'public.premier_add_days(uuid, smallint, integer, text, text, text)',
    'public.premier_refill_settle(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public', f);
    execute format('revoke execute on function %s from anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end
$$;
