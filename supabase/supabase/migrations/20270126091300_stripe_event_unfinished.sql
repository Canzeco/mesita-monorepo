-- MESITA-5874 — a Stripe event whose work died halfway, or that Stripe gave
-- up on, is never lost in silence.
--
--   stripe_platform_events.last_error   why the latest attempt at the
--                                       event's work failed. The receiver
--                                       keeps a failed row (no delete) with
--                                       this note; the next delivery reruns
--                                       it at once. A refund or a dispute on
--                                       a row a runner holds (row_busy) is
--                                       one such note.
--   wallet_reconcile_run()              a fifth nightly check,
--                                       stripe_event_unfinished: an event
--                                       row on either receiver's table still
--                                       unprocessed a day after its latest
--                                       attempt. Stripe retries for about 3
--                                       days; once it stops, the finding in
--                                       Admin › Money issues is how the stamp
--                                       is applied by hand.
--
-- Additive and safe to run twice: one nullable column (if not exists), one
-- function replaced with the four checks it had and one more. EF-only as
-- before: no grant changes.

-- ── 1. Why an event's attempt failed ─────────────────────────────────────
alter table public.stripe_platform_events
  add column if not exists last_error text;

comment on column public.stripe_platform_events.last_error is
  'MESITA-5874: why the latest attempt at this event''s work failed (the receiver keeps the row unprocessed with this note instead of deleting it). The next delivery reruns the work and clears it. Unprocessed for a day: the nightly stripe_event_unfinished finding.';
comment on column public.stripe_platform_events.received_at is
  'MESITA-5874: when the latest attempt at this event''s work started (the first delivery, or a retry that took the row). Unprocessed and older than the receiver''s window (10 minutes): the attempt died, and the next delivery runs the work again.';
comment on column public.stripe_platform_events.processed_at is
  'MESITA-5672: when the receiver finished this event''s work. Null: in progress, failed (last_error) or died; Stripe''s next delivery reruns it (MESITA-5874).';
comment on column public.stripe_connect_events.processed_at is
  'MESITA-3305: when the receiver finished this event''s work. A duplicate id with it set is a replay; a row deleted on a 5xx lets Stripe''s retry run; an unprocessed row older than the receiver''s window is a delivery that died, rerun by the next one (MESITA-5874).';

-- ── 2. The nightly money check reads them ────────────────────────────────
-- The body is 20261202030000's, with stripe_event_unfinished added.
create or replace function public.wallet_reconcile_run()
returns table (run_check text, run_ok boolean, run_found integer, run_error text)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_check text;
  v_found integer;
  v_now timestamptz := now();
begin
  foreach v_check in array array[
    'negative_balance', 'purchase_credit_sum',
    'duplicate_intent', 'refund_over_charge',
    'stripe_event_unfinished'
  ] loop
    begin
      with hits as (
        select 'ledger'::text as kind, md5(e.consumer_id::text || e.place_id::text || e.currency || e.livemode::text)::uuid as sid,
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
           and p.status in ('paid', 'partly_refunded', 'refunded')
           and coalesce(c.credited, 0) <> p.amount_cents + coalesce(p.bonus_cents, 0)
        union all
        select 'intent', md5(d.pi)::uuid, jsonb_build_object('payment_intent', d.pi, 'rows', d.n, 'table', d.tbl)
          from (
            select stripe_payment_intent_id as pi, count(distinct coalesce(basket_lead_id, id)) as n, 'wallet_purchases' as tbl
              from public.wallet_purchases where stripe_payment_intent_id is not null
             group by stripe_payment_intent_id
            union all
            select stripe_payment_intent_id, count(*), 'wallet_payments'
              from public.wallet_payments where stripe_payment_intent_id is not null
             group by stripe_payment_intent_id
          ) d
         where v_check = 'duplicate_intent' and d.n > 1
        union all
        select 'purchase', p.id, jsonb_build_object('refunded_cents', p.refunded_cents, 'amount_cents', p.amount_cents)
          from public.wallet_purchases p
         where v_check = 'refund_over_charge' and coalesce(p.refunded_cents, 0) > p.amount_cents
        union all
        select 'payment', w.id, jsonb_build_object('refunded_cents', w.refunded_cents, 'amount_cents', w.amount_cents)
          from public.wallet_payments w
         where v_check = 'refund_over_charge' and coalesce(w.refunded_cents, 0) > w.amount_cents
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

revoke all on function public.wallet_reconcile_run() from public, anon, authenticated;
grant execute on function public.wallet_reconcile_run() to service_role;

comment on function public.wallet_reconcile_run() is
  'MESITA-5413: runs the nightly wallet checks, each isolated; writes wallet_reconcile_runs and upserts wallet_reconcile_findings. Called by cron-wallet-reconcile. MESITA-5874: stripe_event_unfinished, a Stripe event on either receiver still unprocessed a day after its latest attempt.';
