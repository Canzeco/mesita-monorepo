-- MESITA-5935 — partner commissions settle completely before real money.
--
-- cron-partner-transfers-sync (_shared/partners/commission.ts
-- syncPartnerCommissions) read its two backlogs with a LIMIT and then
-- filtered in the function, so older rows that needed nothing crowded out
-- newer rows that did. The filters now run in SQL, before the LIMIT:
--
--   partner_commissions_missing(livemode, since, limit)
--       the coded purchases of the window, in a state that owes a commission
--       row, that have none (an anti-join on
--       partner_commissions_one_per_purchase), newest first. Both purchase
--       tables, one answer shape.
--   partner_commission_take_backs_open(livemode, limit)
--       the commissions whose take-back is not settled yet (taken_back_cents
--       above reversed_cents + owed_back_cents: a Stripe failure, or a runner
--       that died), oldest touch first. Served by a partial index on the
--       same predicate.
--
-- The nightly money check (wallet_reconcile_run, cron-wallet-reconcile)
-- gains two checks, shown in Admin › Money issues:
--
--   partner_debt_other_currency   a partner owes a take-back in one currency
--                                 (owed_back_cents above recovered_cents)
--                                 while their later commissions are in
--                                 another: partner_commission_net only nets
--                                 the same currency, so that debt is never
--                                 recovered by itself.
--   partner_commission_held       a commission still pending for a partner
--                                 who left the program: it is never
--                                 transferred while they are out (the
--                                 commission stays theirs; Pato decides).
--
-- Both findings name the commission row (subject_kind partner_commission);
-- the findings' livemode trigger now reads that row's mode too.
--
-- Additive and safe to run twice: three partial indexes (if not exists), two
-- read-only functions for service_role, one trigger function and
-- wallet_reconcile_run replaced (the five checks it had, and two more).

-- ── 1. The sweeps' indexes ─────────────────────────────────────────────────

create index if not exists premier_refill_purchases_partner_code_idx
  on public.premier_refill_purchases (livemode, created_at desc)
  where partner_code is not null;

create index if not exists place_creation_payments_partner_code_idx
  on public.place_creation_payments (livemode, created_at desc)
  where partner_code is not null;

create index if not exists partner_commissions_take_back_open_idx
  on public.partner_commissions (livemode, updated_at)
  where taken_back_cents > reversed_cents + owed_back_cents and status not in ('pending', 'void');

-- ── 2. Purchases whose commission a settle path missed ─────────────────────

create or replace function public.partner_commissions_missing(p_livemode boolean, p_since timestamptz, p_limit integer)
returns table (
  kind text,
  id uuid,
  partner_code text,
  livemode boolean,
  payment_intent_id text,
  charge_id text,
  status text,
  plan_status text,
  created_at timestamptz
)
language sql
stable
set search_path = ''
as $function$
  select m.kind, m.id, m.partner_code, m.livemode, m.payment_intent_id, m.charge_id, m.status, m.plan_status, m.created_at
    from (
      select 'premier'::text as kind, r.id, r.partner_code, r.livemode,
             r.stripe_payment_intent_id::text as payment_intent_id, null::text as charge_id,
             r.status::text as status, null::text as plan_status, r.created_at
        from public.premier_refill_purchases r
       where r.partner_code is not null
         and r.livemode = p_livemode
         and r.created_at >= p_since
         and r.status = 'granted'
         and not exists (
           select 1 from public.partner_commissions c
            where c.purchase_kind = 'premier' and c.purchase_id = r.id
         )
      union all
      select 'place_create'::text, p.id, p.partner_code, p.livemode,
             p.payment_intent_id::text, p.stripe_charge_id::text,
             p.status::text, p.plan_status::text, p.created_at
        from public.place_creation_payments p
       where p.partner_code is not null
         and p.livemode = p_livemode
         and p.created_at >= p_since
         and p.status in ('paid', 'creating', 'created')
         and not exists (
           select 1 from public.partner_commissions c
            where c.purchase_kind = 'place_create' and c.purchase_id = p.id
         )
    ) m
   order by m.created_at desc, m.id
   limit greatest(coalesce(p_limit, 100), 1);
$function$;

revoke all on function public.partner_commissions_missing(boolean, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.partner_commissions_missing(boolean, timestamptz, integer) to service_role;

comment on function public.partner_commissions_missing(boolean, timestamptz, integer) is
  'MESITA-5935: coded purchases since p_since, in this Stripe mode, in a state that owes a commission row (premier granted; place_create paid, creating or created), that have none. Newest first; the filter runs before the limit.';

-- ── 3. Take-backs not settled yet ──────────────────────────────────────────

create or replace function public.partner_commission_take_backs_open(p_livemode boolean, p_limit integer)
returns setof public.partner_commissions
language sql
stable
set search_path = ''
as $function$
  select c.*
    from public.partner_commissions c
   where c.livemode = p_livemode
     and c.taken_back_cents > c.reversed_cents + c.owed_back_cents
     and c.status not in ('pending', 'void')
   order by c.updated_at, c.id
   limit greatest(coalesce(p_limit, 100), 1);
$function$;

revoke all on function public.partner_commission_take_backs_open(boolean, integer) from public, anon, authenticated;
grant execute on function public.partner_commission_take_backs_open(boolean, integer) to service_role;

comment on function public.partner_commission_take_backs_open(boolean, integer) is
  'MESITA-5935: commissions in this Stripe mode whose take-back is not settled (taken_back_cents > reversed_cents + owed_back_cents), oldest touch first. The sweep finishes them, genesis_partners on or off.';

-- ── 4. A finding about a commission lists in that commission's mode ────────

create or replace function internal.wallet_reconcile_findings_livemode()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if new.livemode is null then
    if new.subject_kind = 'purchase' then
      select p.livemode into new.livemode from public.wallet_purchases p where p.id = new.subject_id;
    elsif new.subject_kind = 'payment' then
      select w.livemode into new.livemode from public.wallet_payments w where w.id = new.subject_id;
    elsif new.subject_kind = 'partner_commission' then
      select c.livemode into new.livemode from public.partner_commissions c where c.id = new.subject_id;
    end if;
  end if;
  return new;
end;
$$;

-- ── 5. The nightly money check ─────────────────────────────────────────────
-- The body is 20270126091300's, with the two partner checks added.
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
    'partner_debt_other_currency', 'partner_commission_held'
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
  'MESITA-5413: runs the nightly wallet checks, each isolated; writes wallet_reconcile_runs and upserts wallet_reconcile_findings. Called by cron-wallet-reconcile. MESITA-5874: stripe_event_unfinished. MESITA-5935: partner_debt_other_currency (a partner debt no later commission in its currency can recover) and partner_commission_held (a pending commission of a partner who left).';
