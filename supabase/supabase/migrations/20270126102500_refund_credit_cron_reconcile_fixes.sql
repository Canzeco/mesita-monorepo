-- MESITA-6205 — Super Audit money and database findings.
--
-- · wallet_refund_purchase: a purchase that never put credit on the ledger
--   (a given-up needs_review row, paid_at null) is refunded on its row alone:
--   refunded_cents and status move, nothing is reversed, nothing is booked
--   uncovered. Before, the refund clawed back the guest's other credit at the
--   place. Body: 20261219090000's, plus that rule.
-- · wallet_credit_purchase: a payment that arrives late on a given-up
--   (needs_review, paid_at null, uncovered_cents 0) purchase is credited;
--   already_paid is answered only for a purchase that was paid.
-- · place_create_open: the open-checkout cap is counted under the guest's
--   advisory lock, so two at once cannot both pass it.
-- · premier_add_days: source 'code' is gone from the accepted list (the
--   table's CHECK rejects it).
-- · wallet_reconcile_run (nightly money check): negative_balance keys a
--   ledger row with no consumer on 'deleted' instead of failing; the credit
--   sum covers a paid purchase stuck in needs_review; duplicate_intent looks
--   for the same intent on a purchase and a payment; refund_over_charge
--   compares a payment's refunds to card + tip; a new check,
--   credit_on_unpaid_purchase, lists credit on a purchase never paid.
-- · cron_http_failures_scan + job scan-cron-http-failures (every 5 minutes):
--   a cron job's net.http_post run shows succeeded whatever the function
--   answered. The scan reads net._http_response (about 6 hours kept) for a
--   non-2xx answer, a timeout or a transport error, and lists each as a
--   Money issues finding (check cron_http_failed), which clears when the row
--   leaves the table.
--
-- KILL SWITCH for the scan: select cron.unschedule('scan-cron-http-failures');
-- Additive and idempotent: functions replaced with the same signatures, one
-- new function, one job replaced.

create or replace function public.wallet_refund_purchase(p_purchase_id uuid, p_amount_refunded integer, p_reason text default 'refund')
 returns jsonb
 language plpgsql
 security definer
set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_purchases;
  v_new_refunded integer;
  v_delta integer;
  v_target integer;
  v_done integer;
  v_to_reverse integer;
  v_bonus_want integer;
  v_paid_want integer;
  v_bonus_rev integer := 0;
  v_paid_rev integer := 0;
  v_avail integer;
  v_reversed integer;
  v_status text;
  v_fee_refunded integer;
  v_paid_at timestamptz;
  v_credited boolean;
  v_bonus_at timestamptz;
  v_now timestamptz := now();
begin
  if p_amount_refunded is null or p_amount_refunded < 0 then
    return jsonb_build_object('ok', false, 'code', 'bad_amount');
  end if;
  if p_reason is null or p_reason not in ('refund', 'dispute_lost') then
    return jsonb_build_object('ok', false, 'code', 'bad_reason');
  end if;
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.status not in ('paid', 'refunded', 'partly_refunded', 'needs_review') then
    return jsonb_build_object('ok', false, 'code', 'not_paid');
  end if;
  v_new_refunded := least(p_amount_refunded, v.amount_cents);
  v_delta := v_new_refunded - v.refunded_cents;
  if v_delta <= 0 then
    return jsonb_build_object('ok', true, 'outcome', 'already_applied', 'refunded_cents', v.refunded_cents);
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);

  if v.fee_collected = 'application_fee' then
    -- MESITA-5609: the charge carried Mesita's fee. What came back of it is
    -- Stripe's to say (wallet_fee_returned), never this refund's share: a
    -- refund made on the place's Stripe account and a lost dispute return
    -- none. The row is locked above, so the value read is the value kept.
    v_fee_refunded := v.fee_refunded_cents;
  else
    -- MESITA-3461: the refunded share owes no fee; a full refund owes none.
    v_fee_refunded := case
      when v.amount_cents <= 0 or v_new_refunded >= v.amount_cents then v.application_fee_cents
      else (v.application_fee_cents * v_new_refunded) / v.amount_cents end;
    v_fee_refunded := least(greatest(v.fee_refunded_cents, v_fee_refunded), v.application_fee_cents);
  end if;

  -- What should be gone in total once this refund is applied, minus what is
  -- already gone (reversed or recorded uncovered).
  v_target := v_new_refunded + (v.bonus_cents * v_new_refunded) / v.amount_cents;
  v_done := coalesce((select -sum(amount_cents) from public.wallet_entries
                       where purchase_id = v.id and kind = 'reversal'), 0) + v.uncovered_cents;
  v_to_reverse := greatest(v_target - v_done, 0);
  -- MESITA-6205: a purchase that never put credit on the ledger (needs_review
  -- on a given-up row, paid_at null) has nothing of its own to reverse. Without
  -- this the refund would take the guest's other credit at the place, or book
  -- an uncovered amount for credit that never existed. The refund is recorded
  -- (refunded_cents, status) with zero reversal and zero uncovered.
  v_credited := exists (select 1 from public.wallet_entries
                         where purchase_id = v.id and amount_cents > 0
                           and kind in ('voucher', 'prepay', 'bonus'));
  if not v_credited then
    v_to_reverse := 0;
  end if;

  -- This refund's share per part: X of what was paid, X x bonus / price of
  -- the bonus (the bonus share of the earlier refunds is already done).
  v_bonus_want := least(greatest((v.bonus_cents * v_new_refunded) / v.amount_cents
                                 - (v.bonus_cents * v.refunded_cents) / v.amount_cents, 0),
                        v.bonus_cents, v_to_reverse);
  v_paid_want := v_to_reverse - v_bonus_want;

  select min(available_at) into v_paid_at from public.wallet_entries
   where purchase_id = v.id and kind in ('voucher', 'prepay') and amount_cents > 0;
  select min(available_at) into v_bonus_at from public.wallet_entries
   where purchase_id = v.id and kind = 'bonus' and amount_cents > 0;

  select greatest(available_cents, 0) into v_avail
    from public.wallet_balance(v.consumer_id, v.place_id, v.currency, v.livemode, v_now);
  v_avail := coalesce(v_avail, 0);

  -- MESITA-5145: each part on its own. Still pending, the part's reversal
  -- lands with it (capped by this purchase's own part), so it never eats
  -- other credit and Available never dips below zero. Landed, it reverses
  -- now, capped by what is available now (after the bonus part's).
  if v_bonus_want > 0 then
    if v_bonus_at is not null and v_bonus_at > v_now then
      v_bonus_rev := v_bonus_want;
    else
      v_bonus_rev := least(v_bonus_want, v_avail);
      v_avail := v_avail - v_bonus_rev;
      v_bonus_at := v_now;
    end if;
    if v_bonus_rev > 0 then
      insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, reason)
      values (v.consumer_id, v.place_id, 'reversal', -v_bonus_rev, v.currency, v.id, v.livemode, v_bonus_at, p_reason);
    end if;
  end if;
  if v_paid_want > 0 then
    if v_paid_at is not null and v_paid_at > v_now then
      v_paid_rev := v_paid_want;
    else
      v_paid_rev := least(v_paid_want, v_avail);
      v_paid_at := v_now;
    end if;
    if v_paid_rev > 0 then
      insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, reason)
      values (v.consumer_id, v.place_id, 'reversal', -v_paid_rev, v.currency, v.id, v.livemode, v_paid_at, p_reason);
    end if;
  end if;
  v_reversed := v_bonus_rev + v_paid_rev;

  v_status := case
    when v.uncovered_cents + (v_to_reverse - v_reversed) > 0 then 'needs_review'
    when v_new_refunded >= v.amount_cents then 'refunded'
    else 'partly_refunded'
  end;
  update public.wallet_purchases
     set refunded_cents = v_new_refunded,
         uncovered_cents = uncovered_cents + (v_to_reverse - v_reversed),
         fee_refunded_cents = v_fee_refunded,
         status = v_status,
         -- MESITA-6205: a refund proves the payment arrived; a refunded row
         -- always carries paid_at (wallet_purchases_paid_at_chk).
         paid_at = case when v_credited then paid_at else coalesce(paid_at, v_now) end,
         updated_at = now()
   where id = v.id;

  return jsonb_build_object('ok', true, 'outcome', 'applied', 'delta_cents', v_delta,
    'reversed_cents', v_reversed, 'uncovered_cents', v_to_reverse - v_reversed, 'status', v_status,
    'bonus_reversed_cents', v_bonus_rev, 'paid_reversed_cents', v_paid_rev);
end;
$function$;

create or replace function public.wallet_credit_purchase(
  p_purchase_id uuid, p_payment_intent text, p_available_at timestamptz default null,
  p_bonus_available_at timestamptz default null)
 returns jsonb
 language plpgsql
 security definer
set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_purchases;
  v_kind text;
  v_at timestamptz := coalesce(p_available_at, now());
  -- A Postgres default cannot name another parameter: worked out here, so a
  -- caller that leaves the bonus time out never gets the bonus early.
  v_bonus_at timestamptz := coalesce(p_bonus_available_at,
                                     greatest(coalesce(p_available_at, now()), now() + interval '3 hours'));
  v_notification uuid;
begin
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- MESITA-6205: needs_review on a row never paid (the cron gave up on it,
  -- paid_at null, nothing uncovered) is a payment that arrived late: it is
  -- credited like an open one. already_paid is only for a row that was paid.
  if v.status in ('paid', 'refunded', 'partly_refunded')
     or (v.status = 'needs_review' and (v.paid_at is not null or v.uncovered_cents <> 0)) then
    return jsonb_build_object('ok', true, 'outcome', 'already_paid');
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);

  update public.wallet_purchases
     set status = 'paid', paid_at = now(), updated_at = now(),
         stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id)
   where id = p_purchase_id;

  v_kind := case when v.voucher is null then 'prepay' else 'voucher' end;
  -- MESITA-5145: what the guest paid is spendable at once; the bonus lands
  -- at its own time (3 hours after the charge).
  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
  values (v.consumer_id, v.place_id, v_kind, v.amount_cents, v.currency, v.id, v.livemode, v_at);
  if v.bonus_cents > 0 then
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
    values (v.consumer_id, v.place_id, 'bonus', v.bonus_cents, v.currency, v.id, v.livemode, v_bonus_at);
  end if;

  -- MESITA-5757: the guest is told, once per purchase, whoever credits it.
  -- A courtesy row never undoes the money: a failure is a warning, and the
  -- credit stands.
  begin
    v_notification := public.wallet_notify_purchase_credited(v.id, v_bonus_at);
  exception when others then
    raise warning 'wallet_credit_purchase: credit_arrived not written for %: %', v.id, sqlerrm;
  end;

  return jsonb_strip_nulls(jsonb_build_object(
    'ok', true, 'outcome', 'credited',
    'notification_id', v_notification,
    'consumer_id', v.consumer_id,
    'place_id', v.place_id));
end;
$function$;

create or replace function public.place_create_open(
  p_consumer_id uuid,
  p_google_place_id text,
  p_name text,
  p_amount_cents integer,
  p_livemode boolean,
  p_max_open integer default 3,
  p_plan_tier smallint default 0,
  p_place_amount_cents integer default null,
  p_plan_amount_cents integer default 0,
  p_partner_code text default null,
  p_list_amount_cents integer default null,
  p_discount_cents integer default 0
)
 returns jsonb
 language plpgsql
 security definer
set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_row public.place_creation_payments;
  v_tier smallint := coalesce(p_plan_tier, 0);
  v_plan_cents integer := coalesce(p_plan_amount_cents, 0);
  v_place_cents integer := p_place_amount_cents;
begin
  if v_place_cents is null and v_tier = 0 and v_plan_cents = 0 then
    v_place_cents := p_amount_cents;
  end if;

  -- MESITA-6205: two checkouts of one guest opened at once both counted the
  -- open ones before either inserted; the guest's lock makes the count and the
  -- insert one step.
  perform pg_advisory_xact_lock(hashtext('place_create_open:' || p_consumer_id::text));

  insert into public.place_creation_payments
    (consumer_id, google_place_id, name, amount_cents, livemode, plan_tier, place_amount_cents, plan_amount_cents,
     partner_code, list_amount_cents, discount_cents)
  select p_consumer_id, p_google_place_id, nullif(left(coalesce(p_name, ''), 300), ''), p_amount_cents, p_livemode,
         v_tier, v_place_cents, v_plan_cents,
         p_partner_code, p_list_amount_cents, coalesce(p_discount_cents, 0)
   where (select count(*) from public.place_creation_payments
           where consumer_id = p_consumer_id and status = 'open') < p_max_open
  on conflict (consumer_id, google_place_id) where status = 'open' do nothing
  returning * into v_row;
  if v_row.id is not null then
    return jsonb_build_object('outcome', 'inserted', 'row', to_jsonb(v_row));
  end if;

  select * into v_row from public.place_creation_payments
   where consumer_id = p_consumer_id and google_place_id = p_google_place_id and status = 'open';
  if v_row.id is not null then
    return jsonb_build_object('outcome', 'reused', 'row', to_jsonb(v_row));
  end if;
  return jsonb_build_object('outcome', 'too_many');
end;
$function$;

create or replace function public.premier_add_days(p_place_id uuid, p_tier smallint, p_days integer, p_source text, p_by text, p_request_id text)
 returns jsonb
 language plpgsql
 security definer
set search_path to pg_catalog, public, pg_temp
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

create or replace function public.wallet_reconcile_run()
returns table (run_check text, run_ok boolean, run_found integer, run_error text)
language plpgsql
security definer
set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_check text;
  v_found integer;
  v_now timestamptz := now();
begin
  foreach v_check in array array[
    'negative_balance', 'purchase_credit_sum',
    'duplicate_intent', 'refund_over_charge',
    'stripe_event_unfinished',
    'partner_debt_other_currency', 'partner_commission_held',
    'partner_take_back_stuck', 'credit_on_unpaid_purchase'
  ] loop
    begin
      with hits as (
        select 'ledger'::text as kind, md5(coalesce(e.consumer_id::text, 'deleted') || e.place_id::text || e.currency || e.livemode::text)::uuid as sid,
               jsonb_build_object('consumer_id', e.consumer_id, 'place_id', e.place_id, 'currency', e.currency,
                                  'livemode', e.livemode, 'balance_cents', sum(e.amount_cents)) as detail
          from public.wallet_entries e
         where v_check = 'negative_balance'
         group by e.consumer_id, e.place_id, e.currency, e.livemode
        having sum(e.amount_cents) < 0
        union all
        select 'purchase', p.id, jsonb_build_object('expected_cents', p.amount_cents + coalesce(p.bonus_cents, 0),
                                                    'credited_cents', coalesce(c.credited, 0), 'status', p.status)
          from public.wallet_purchases p
          left join lateral (
            select sum(e.amount_cents) as credited from public.wallet_entries e
             where e.purchase_id = p.id and e.kind in ('prepay', 'voucher', 'bonus')
          ) c on true
         where v_check = 'purchase_credit_sum'
           and p.status in ('paid', 'partly_refunded', 'refunded', 'needs_review')
           and p.paid_at is not null
           -- MESITA-6205: a refund of a purchase that never had credit
           -- (given up, then refunded) is complete with none.
           and not (coalesce(c.credited, 0) = 0 and p.refunded_cents > 0)
           and coalesce(c.credited, 0) <> p.amount_cents + coalesce(p.bonus_cents, 0)
        union all
        select 'intent', md5(d.pi)::uuid, jsonb_build_object('payment_intent', d.pi, 'rows', d.n, 'table', d.tbl)
          from (
            select stripe_payment_intent_id as pi, count(distinct coalesce(basket_lead_id, id)) as n, 'wallet_purchases' as tbl
              from public.wallet_purchases where stripe_payment_intent_id is not null
             group by stripe_payment_intent_id
            union all
            -- MESITA-6205: the same intent on a voucher purchase and on a
            -- payment (each table keeps its own intent unique).
            select p.stripe_payment_intent_id, 2, 'wallet_purchases+wallet_payments'
              from public.wallet_purchases p
             where p.stripe_payment_intent_id is not null
               and exists (select 1 from public.wallet_payments w
                            where w.stripe_payment_intent_id = p.stripe_payment_intent_id)
             group by p.stripe_payment_intent_id
          ) d
         where v_check = 'duplicate_intent' and d.n > 1
        union all
        select 'payment', w.id, jsonb_build_object('refunded_cents', w.refunded_cents, 'charged_cents', w.card_cents + w.tip_cents)
          from public.wallet_payments w
         where v_check = 'refund_over_charge' and coalesce(w.refunded_cents, 0) > w.card_cents + w.tip_cents
        union all
        select 'stripe_event', md5('stripe_platform_events:' || s.id)::uuid,
               jsonb_build_object('table', 'stripe_platform_events', 'event_id', s.id, 'type', s.type,
                                  'received_at', s.received_at, 'last_error', s.last_error)
          from public.stripe_platform_events s
         where v_check = 'stripe_event_unfinished'
           and s.processed_at is null and s.received_at < v_now - interval '1 day'
        union all
        select 'stripe_event', md5('stripe_connect_events:' || c.id)::uuid,
               jsonb_build_object('table', 'stripe_connect_events', 'event_id', c.id, 'type', c.type,
                                  'account', c.account, 'received_at', c.received_at)
          from public.stripe_connect_events c
         where v_check = 'stripe_event_unfinished'
           and c.processed_at is null and c.received_at < v_now - interval '1 day'
        union all
        -- MESITA-5935: a debt partner_commission_net cannot recover, since
        -- the partner's later commissions are in another currency.
        select 'partner_commission', d.id,
               jsonb_build_object('partner_id', d.partner_id, 'code', d.code, 'currency', d.currency,
                                  'livemode', d.livemode, 'owed_cents', d.owed_back_cents - d.recovered_cents,
                                  'other_currencies', o.currencies)
          from public.partner_commissions d
          join lateral (
            select jsonb_agg(distinct c.currency) as currencies
              from public.partner_commissions c
             where c.partner_id = d.partner_id
               and c.livemode = d.livemode
               and c.currency <> d.currency
               and c.status in ('pending', 'transferred')
               and c.created_at > d.created_at
          ) o on o.currencies is not null
         where v_check = 'partner_debt_other_currency'
           and d.owed_back_cents > d.recovered_cents
        union all
        -- MESITA-5935: a pending commission of a partner who left the
        -- program waits for Pato, never for a transfer.
        select 'partner_commission', c.id,
               jsonb_build_object('partner_id', c.partner_id, 'code', c.code, 'currency', c.currency,
                                  'livemode', c.livemode, 'commission_cents', c.commission_cents,
                                  'partner_left_at', p.deactivated_at)
          from public.partner_commissions c
          join public.partners p on p.id = c.partner_id
         where v_check = 'partner_commission_held'
           and c.status = 'pending'
           and p.deactivated_at is not null
        union all
        -- MESITA-5952: a take-back the sweep has retried for more than a
        -- day (Stripe keeps rejecting the reversal, reversal_rejected).
        select 'partner_commission', t.id,
               jsonb_build_object('partner_id', t.partner_id, 'code', t.code, 'currency', t.currency,
                                  'livemode', t.livemode,
                                  'due_back_cents', t.taken_back_cents - t.reversed_cents - t.owed_back_cents,
                                  'transfer', t.stripe_transfer_id, 'open_since', t.take_back_open_since)
          from public.partner_commissions t
         where v_check = 'partner_take_back_stuck'
           and t.taken_back_cents > t.reversed_cents + t.owed_back_cents
           and t.status not in ('pending', 'void')
           and t.take_back_open_since < v_now - interval '24 hours'
        union all
        -- MESITA-6205: credit on the ledger of a purchase that was never paid.
        select 'purchase', p.id, jsonb_build_object('credited_cents', c.credited, 'status', p.status)
          from public.wallet_purchases p
          join lateral (
            select sum(e.amount_cents) as credited from public.wallet_entries e
             where e.purchase_id = p.id and e.kind in ('prepay', 'voucher', 'bonus') and e.amount_cents > 0
          ) c on c.credited > 0
         where v_check = 'credit_on_unpaid_purchase'
           and (p.paid_at is null or p.status in ('opening', 'open', 'failed', 'expired'))
      ), up as (
        insert into public.wallet_reconcile_findings (check_key, subject_kind, subject_id, detail, first_seen_at, last_seen_at)
        select v_check, h.kind, h.sid, h.detail, v_now, v_now from hits h
        on conflict (check_key, subject_kind, subject_id)
          do update set detail = excluded.detail, last_seen_at = excluded.last_seen_at
        returning 1
      )
      select count(*) into v_found from up;

      insert into public.wallet_reconcile_runs (check_key, ran_at, ok, found) values (v_check, v_now, true, v_found);
      run_check := v_check; run_ok := true; run_found := v_found; run_error := null;
      return next;
    exception when others then
      insert into public.wallet_reconcile_runs (check_key, ran_at, ok, found, error) values (v_check, v_now, false, 0, sqlerrm);
      run_check := v_check; run_ok := false; run_found := 0; run_error := sqlerrm;
      return next;
    end;
  end loop;
end;
$function$;

comment on function public.wallet_reconcile_run() is
  'MESITA-5413: runs the nightly wallet checks, each isolated; writes wallet_reconcile_runs and upserts wallet_reconcile_findings. Called by cron-wallet-reconcile. MESITA-5874: stripe_event_unfinished. MESITA-5935: partner_debt_other_currency and partner_commission_held. MESITA-5952: partner_take_back_stuck. MESITA-6205: credit_on_unpaid_purchase; the credit sum covers needs_review; duplicate_intent across purchases and payments; refund_over_charge on card + tip.';

-- ── Cron HTTP failures ─────────────────────────────────────────────────────
create or replace function internal.cron_http_failures_scan()
returns integer
language plpgsql
security definer
set search_path to pg_catalog, pg_temp
as $function$
declare
  v_now timestamptz := now();
  v_found integer;
begin
  begin
    with hits as (
      select r.id, r.status_code, r.timed_out, r.error_msg, r.created
        from net._http_response r
       where r.created > v_now - interval '6 hours'
         and (r.timed_out is true or r.error_msg is not null
              or r.status_code is null or r.status_code not between 200 and 299)
    ), up as (
      insert into public.wallet_reconcile_findings (check_key, subject_kind, subject_id, detail, first_seen_at, last_seen_at)
      select 'cron_http_failed', 'cron_call', md5('net._http_response:' || h.id)::uuid,
             jsonb_build_object('request_id', h.id, 'status_code', h.status_code, 'timed_out', h.timed_out,
                                'error', h.error_msg, 'called_at', h.created),
             v_now, v_now
        from hits h
      on conflict (check_key, subject_kind, subject_id)
        do update set last_seen_at = excluded.last_seen_at
      returning 1
    )
    select count(*) into v_found from up;
    insert into public.wallet_reconcile_runs (check_key, ran_at, ok, found) values ('cron_http_failed', v_now, true, v_found);
  exception when others then
    insert into public.wallet_reconcile_runs (check_key, ran_at, ok, found, error) values ('cron_http_failed', v_now, false, 0, sqlerrm);
    v_found := 0;
  end;
  return v_found;
end;
$function$;
revoke all on function internal.cron_http_failures_scan() from public, anon, authenticated;

comment on function internal.cron_http_failures_scan() is
  'MESITA-6205: lists a cron job''s failed HTTP call (non-2xx, timeout, transport error; read from net._http_response, about 6 hours kept) as a wallet_reconcile_findings row, check cron_http_failed. Run by job scan-cron-http-failures every 5 minutes.';

select cron.unschedule('scan-cron-http-failures')
where exists (select 1 from cron.job where jobname = 'scan-cron-http-failures');

select cron.schedule('scan-cron-http-failures', '2-59/5 * * * *', $$select internal.cron_http_failures_scan();$$);
