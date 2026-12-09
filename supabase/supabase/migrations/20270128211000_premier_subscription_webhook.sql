-- MESITA-6463 (pricing plan step 2, part 3 of 5): the platform webhook
-- drives Premier subscriptions.
--
--   stripe_platform_events.error_code / error_detail
--       a 200 that is not a clean success (metadata_mismatch, unknown_row,
--       refunded_duplicate, …) is recorded on the event's own row, so Admin
--       can list them. error_detail holds ids only: never an email or card
--       data.
--   premier_subscriptions.stripe_refund_id
--       the refund of a duplicate payment, stored with refunded_duplicate.
--   premier_subscription_sync(row_id, stripe)
--       THE transition. The Edge Function reads the subscription from Stripe
--       and hands its state here; this function locks the row FOR UPDATE and
--       rewrites it, so events in any order land the same row (supabase-js
--       has no multi-statement transactions, so the whole step is one call).
--   premier_subscription_mark_duplicate(row_id, refund_id, stripe)
--       a second paid subscription for a place already live: refunded in
--       Stripe first (Idempotency-Key = the event id), then this call writes
--       refunded_duplicate and the refund id together.
--
-- Both recompute the place's level (place_premier_recompute) after writing;
-- neither writes places.premier_tier itself.
--
-- Rollback: drop the two functions, then
--   alter table public.premier_subscriptions drop column stripe_refund_id;
--   alter table public.stripe_platform_events drop column error_code, drop column error_detail;

alter table public.stripe_platform_events
  add column if not exists error_code text,
  add column if not exists error_detail text;

alter table public.stripe_platform_events
  drop constraint if exists stripe_platform_events_error_detail_len;
alter table public.stripe_platform_events
  add constraint stripe_platform_events_error_detail_len check (error_detail is null or length(error_detail) <= 1000);

comment on column public.stripe_platform_events.error_code is
  'MESITA-6463: why a 200 was not a clean success (metadata_mismatch, unknown_row, refunded_duplicate, …). Admin lists rows with one; resync (admin-premier-ops) is the fix line.';
comment on column public.stripe_platform_events.error_detail is
  'MESITA-6463: the ids behind error_code, as JSON text. Redacted: never an email or card data.';

alter table public.premier_subscriptions
  add column if not exists stripe_refund_id text;

comment on column public.premier_subscriptions.stripe_refund_id is
  'MESITA-6463: the refund of a duplicate payment (status refunded_duplicate).';

-- ── The transition ────────────────────────────────────────────────────────
--
-- p_stripe (jsonb, what Stripe says now):
--   subscription_id       sub_…
--   session_id            cs_… (only when known)
--   status                active | past_due | scheduled | canceled | keep
--                         (keep: Stripe's state is not one of ours yet, e.g.
--                         incomplete; the ids and period are still written)
--   tier                  1 | 2 (null keeps the row's)
--   starts_at, current_period_end   ISO timestamps or null
--   cancel_at_period_end  boolean
--   place_id, payer_id    the metadata, cross-checked against the row
--   livemode              the row's mode when it is adopted
--   adopt                 true: a paid Checkout whose reservation row is gone
--                         (released while it was being paid) is written back
--                         under the same id from its metadata
--
-- Answers {outcome, …}:
--   synced              {from, to, tier_from, tier_to, place_id}
--   unknown_row         no row and nothing to adopt
--   metadata_mismatch   {row_place_id, row_payer_id}: nothing written
--   subscription_mismatch  the row already holds another sub_…
--   terminal            {status}: canceled and refunded_duplicate never revive
--   duplicate           {other_id}: the place already has another live row;
--                       nothing written (the caller refunds, then
--                       premier_subscription_mark_duplicate)
-- A reservation of another payer that stood in the way (the index allows one
-- active row) is deleted and named in released_session_id, for the caller to
-- expire at Stripe. An owner's scheduled row going live first retires the
-- payer's live row (→ canceled), in this same transaction.
create or replace function public.premier_subscription_sync(p_row_id uuid, p_stripe jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v public.premier_subscriptions;
  o public.premier_subscriptions;
  v_target text := coalesce(p_stripe ->> 'status', 'keep');
  v_sub text := nullif(p_stripe ->> 'subscription_id', '');
  v_session text := nullif(p_stripe ->> 'session_id', '');
  v_tier smallint := nullif(p_stripe ->> 'tier', '')::smallint;
  v_place uuid := nullif(p_stripe ->> 'place_id', '')::uuid;
  v_payer uuid := nullif(p_stripe ->> 'payer_id', '')::uuid;
  v_starts timestamptz := nullif(p_stripe ->> 'starts_at', '')::timestamptz;
  v_end timestamptz := nullif(p_stripe ->> 'current_period_end', '')::timestamptz;
  v_cancel boolean := coalesce((p_stripe ->> 'cancel_at_period_end')::boolean, false);
  v_released text;
  v_from text;
  v_tier_from smallint;
begin
  if v_target not in ('active', 'past_due', 'scheduled', 'canceled', 'keep') then
    raise exception 'premier_subscription_sync: status % is not a transition', v_target using errcode = '22023';
  end if;
  if v_tier is not null and v_tier not in (1, 2) then
    raise exception 'premier_subscription_sync: tier % is not 1 or 2', v_tier using errcode = '22023';
  end if;

  select * into v from public.premier_subscriptions where id = p_row_id for update;

  if not found then
    if coalesce((p_stripe ->> 'adopt')::boolean, false) is not true
       or v_place is null or v_tier is null or v_target not in ('active', 'past_due', 'scheduled') then
      return jsonb_build_object('outcome', 'unknown_row');
    end if;
    if v_target in ('active', 'past_due') then
      select * into o from public.premier_subscriptions
       where place_id = v_place and status in ('active', 'past_due')
       for update;
      if found then
        return jsonb_build_object('outcome', 'duplicate', 'other_id', o.id, 'place_id', v_place);
      end if;
      delete from public.premier_subscriptions
       where place_id = v_place and status in ('pending_checkout', 'unknown')
      returning stripe_checkout_session_id into v_released;
    end if;
    insert into public.premier_subscriptions (
      id, place_id, payer_id, tier, status, stripe_subscription_id, stripe_checkout_session_id,
      starts_at, current_period_end, cancel_at_period_end, livemode
    ) values (
      p_row_id, v_place, v_payer, v_tier, v_target, v_sub, v_session,
      v_starts, v_end, v_cancel, coalesce((p_stripe ->> 'livemode')::boolean, false)
    );
    perform public.place_premier_recompute(v_place);
    return jsonb_build_object('outcome', 'synced', 'from', null, 'to', v_target, 'tier_from', null, 'tier_to', v_tier,
      'place_id', v_place, 'adopted', true, 'released_session_id', v_released);
  end if;

  -- Our row decides place and payer; the metadata only cross-checks.
  if (v_place is not null and v_place <> v.place_id)
     or (v_payer is not null and v.payer_id is not null and v_payer <> v.payer_id) then
    return jsonb_build_object('outcome', 'metadata_mismatch', 'row_place_id', v.place_id, 'row_payer_id', v.payer_id);
  end if;
  if v_sub is not null and v.stripe_subscription_id is not null and v_sub <> v.stripe_subscription_id then
    return jsonb_build_object('outcome', 'subscription_mismatch', 'row_subscription_id', v.stripe_subscription_id);
  end if;
  if v.status in ('canceled', 'refunded_duplicate') then
    return jsonb_build_object('outcome', 'terminal', 'status', v.status, 'place_id', v.place_id);
  end if;

  v_from := v.status;
  v_tier_from := v.tier;
  if v_target = 'keep' then v_target := v.status; end if;

  if v_target in ('active', 'past_due') and v.status not in ('active', 'past_due') then
    if v.status in ('scheduled', 'pending_scheduled') then
      -- The owner's subscription starts: the payer's row retires first, so
      -- the one-active index never sees two live rows, whatever the order.
      update public.premier_subscriptions
         set status = 'canceled'
       where place_id = v.place_id and id <> v.id and status in ('active', 'past_due');
      delete from public.premier_subscriptions
       where place_id = v.place_id and id <> v.id and status in ('pending_checkout', 'unknown')
      returning stripe_checkout_session_id into v_released;
    else
      select * into o from public.premier_subscriptions
       where place_id = v.place_id and id <> v.id and status in ('active', 'past_due')
       for update;
      if found then
        return jsonb_build_object('outcome', 'duplicate', 'other_id', o.id, 'place_id', v.place_id);
      end if;
      delete from public.premier_subscriptions
       where place_id = v.place_id and id <> v.id and status in ('pending_checkout', 'unknown')
      returning stripe_checkout_session_id into v_released;
    end if;
  end if;

  update public.premier_subscriptions
     set status = v_target,
         stripe_subscription_id = coalesce(v.stripe_subscription_id, v_sub),
         stripe_checkout_session_id = coalesce(v.stripe_checkout_session_id, v_session),
         tier = coalesce(v_tier, v.tier),
         starts_at = coalesce(v_starts, v.starts_at),
         current_period_end = coalesce(v_end, v.current_period_end),
         cancel_at_period_end = v_cancel,
         expires_at = case when v_target in ('active', 'past_due', 'scheduled', 'canceled') then null else v.expires_at end
   where id = v.id;

  perform public.place_premier_recompute(v.place_id);

  return jsonb_build_object('outcome', 'synced', 'from', v_from, 'to', v_target, 'tier_from', v_tier_from,
    'tier_to', coalesce(v_tier, v.tier), 'place_id', v.place_id, 'released_session_id', v_released);
end;
$function$;

comment on function public.premier_subscription_sync(uuid, jsonb) is
  'MESITA-6463: the one transition of a premier_subscriptions row: locks it FOR UPDATE and rewrites it from what Stripe says now (status, tier, period, renewal), then recomputes the place''s level. Order-free; terminal rows never revive; a second live row is answered duplicate, unwritten.';

-- ── A duplicate payment, refunded ─────────────────────────────────────────
create or replace function public.premier_subscription_mark_duplicate(p_row_id uuid, p_refund_id text, p_stripe jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v public.premier_subscriptions;
  v_place uuid := nullif(p_stripe ->> 'place_id', '')::uuid;
  v_tier smallint := nullif(p_stripe ->> 'tier', '')::smallint;
begin
  select * into v from public.premier_subscriptions where id = p_row_id for update;
  if not found then
    if v_place is null or v_tier is null then
      return jsonb_build_object('outcome', 'unknown_row');
    end if;
    insert into public.premier_subscriptions (
      id, place_id, payer_id, tier, status, stripe_subscription_id, stripe_checkout_session_id,
      stripe_refund_id, livemode
    ) values (
      p_row_id, v_place, nullif(p_stripe ->> 'payer_id', '')::uuid, v_tier, 'refunded_duplicate',
      nullif(p_stripe ->> 'subscription_id', ''), nullif(p_stripe ->> 'session_id', ''),
      p_refund_id, coalesce((p_stripe ->> 'livemode')::boolean, false)
    );
    return jsonb_build_object('outcome', 'refunded_duplicate', 'place_id', v_place, 'adopted', true);
  end if;
  if v.status = 'refunded_duplicate' then
    return jsonb_build_object('outcome', 'refunded_duplicate', 'place_id', v.place_id, 'replayed', true);
  end if;
  if v.status not in ('pending_checkout', 'unknown') then
    return jsonb_build_object('outcome', 'not_duplicate', 'status', v.status, 'place_id', v.place_id);
  end if;
  update public.premier_subscriptions
     set status = 'refunded_duplicate',
         stripe_refund_id = p_refund_id,
         stripe_subscription_id = coalesce(stripe_subscription_id, nullif(p_stripe ->> 'subscription_id', '')),
         stripe_checkout_session_id = coalesce(stripe_checkout_session_id, nullif(p_stripe ->> 'session_id', '')),
         expires_at = null
   where id = v.id;
  perform public.place_premier_recompute(v.place_id);
  return jsonb_build_object('outcome', 'refunded_duplicate', 'place_id', v.place_id);
end;
$function$;

comment on function public.premier_subscription_mark_duplicate(uuid, text, jsonb) is
  'MESITA-6463: a second paid subscription for a place already live, refunded in Stripe: the reservation (or its row written back) becomes refunded_duplicate with the refund id, in one write.';

revoke all on function public.premier_subscription_sync(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.premier_subscription_mark_duplicate(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.premier_subscription_sync(uuid, jsonb) to service_role;
grant execute on function public.premier_subscription_mark_duplicate(uuid, text, jsonb) to service_role;
