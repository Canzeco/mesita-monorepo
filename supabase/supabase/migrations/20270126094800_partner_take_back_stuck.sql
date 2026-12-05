-- MESITA-5952 — Admin › Money issues lists a partner take-back Stripe keeps
-- rejecting.
--
-- Since MESITA-5950 a transfer reversal Stripe answers with a 4xx that is
-- not a balance refusal (reversal_rejected) is never the partner's debt: the
-- take-back stays unsettled (taken_back_cents above reversed_cents +
-- owed_back_cents) and cron-partner-transfers-sync retries it every 5
-- minutes. Each retry writes the row (updated_at moves), so the row's age
-- cannot say how long the take-back has been open. The row now says it:
--
--   partner_commissions.take_back_open_since
--       when the take-back became unsettled, on a row the sweep retries
--       (status transferred, reversed or owed_back: the predicate of
--       partner_commission_take_backs_open); null otherwise. A trigger keeps
--       it: set once when the row becomes unsettled, kept while it stays
--       so (a retry or a larger take-back does not move it), cleared when
--       it settles.
--
-- The nightly money check (wallet_reconcile_run, cron-wallet-reconcile)
-- gains one check, shown in Admin › Money issues:
--
--   partner_take_back_stuck   a commission whose take-back has been
--                             unsettled for more than 24 hours: one finding
--                             per row, with the partner, the code, the
--                             currency and the cents still due back.
--
-- Additive and safe to run twice: one nullable column (if not exists), its
-- trigger (replaced), a backfill that only fills nulls, and
-- wallet_reconcile_run replaced (the seven checks it had, and one more).

-- ── 1. When the take-back became unsettled ─────────────────────────────────

alter table public.partner_commissions
  add column if not exists take_back_open_since timestamptz;

comment on column public.partner_commissions.take_back_open_since is
  'MESITA-5952: when this row''s take-back became unsettled (taken_back_cents > reversed_cents + owed_back_cents, status transferred, reversed or owed_back); null when settled. Kept by trigger partner_commissions_take_back_open_since; the nightly check partner_take_back_stuck reads it.';

create or replace function internal.partner_commissions_take_back_open_since()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.taken_back_cents > new.reversed_cents + new.owed_back_cents
     and new.status not in ('pending', 'void') then
    -- Unchanged on an update that does not name the column: the first time
    -- stays. A row that just became unsettled carries null, so now().
    new.take_back_open_since := coalesce(new.take_back_open_since, now());
  else
    new.take_back_open_since := null;
  end if;
  return new;
end;
$$;

revoke all on function internal.partner_commissions_take_back_open_since() from public, anon, authenticated;

drop trigger if exists partner_commissions_take_back_open_since on public.partner_commissions;
create trigger partner_commissions_take_back_open_since
  before insert or update on public.partner_commissions
  for each row execute function internal.partner_commissions_take_back_open_since();

-- The take-backs already open: the row's last write is the latest moment
-- they can have opened, so a stuck one is listed at most 24 hours late and
-- a fresh one is never listed early.
update public.partner_commissions
   set take_back_open_since = updated_at
 where take_back_open_since is null
   and taken_back_cents > reversed_cents + owed_back_cents
   and status not in ('pending', 'void');

-- ── 2. The nightly money check ─────────────────────────────────────────────
-- The body is 20270126094600's, with partner_take_back_stuck added.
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
    'stripe_event_unfinished',
    'partner_debt_other_currency', 'partner_commission_held',
    'partner_take_back_stuck'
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
  'MESITA-5413: runs the nightly wallet checks, each isolated; writes wallet_reconcile_runs and upserts wallet_reconcile_findings. Called by cron-wallet-reconcile. MESITA-5874: stripe_event_unfinished. MESITA-5935: partner_debt_other_currency (a partner debt no later commission in its currency can recover) and partner_commission_held (a pending commission of a partner who left). MESITA-5952: partner_take_back_stuck (a take-back unsettled for more than 24 hours).';
