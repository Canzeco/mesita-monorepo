-- MESITA-7132: referral commissions are paid to the person's bank account
-- through a payout (MESITA-7129), never by a Stripe transfer to a connected
-- account of theirs.
--
-- What a commission is. The row keeps facts: what it earned
-- (commission_cents, never changed), how much a refund or a lost dispute took
-- back (taken_back_cents, only up), when the purchase became final
-- (final_at), when Stripe makes the buyer's money available (available_on,
-- the charge's own date), when an open dispute began (disputed_at), and the
-- payout that pays it (payout_id). Where it stands is worked out from them
-- every time it is asked, never stored:
--
--   void        nothing of it is left
--   on_hold     the buyer disputes the charge
--   clearing    the purchase is not final, or the buyer's money is not
--               available yet
--   payable     it can go in the next payout
--   in_payout   a payout that was sent, or is being sent, pays it
--
-- A payout that failed, was returned or was canceled pays nothing, so its
-- commissions are payable again with no write here.
--
-- Taking money back needs no bookkeeping either. What a person owes Mesita is
-- what was sent to them less what they keep of the commissions those payouts
-- paid. A refund after the payment lowers the second number, and the next
-- payout is that much smaller. A dispute won raises it again.
--
--   partner_commission_standing   one row per commission
--   referral_ledger               one row per person and currency: what the
--                                 next payout pays and how much it is
--   referral_payout_open          opens that payout: payout_open's arguments
--                                 and answer, the commissions linked to it in
--                                 the same transaction
--   partner_commissions_to_step   the rows the cron still has to look at
--
-- Config, both null until Pato sets them: the least a payout may send, and
-- extra days to wait for disputes after the buyer's money is available.
--
-- The columns and functions of the old transfers stay for now: the functions
-- deployed from main use them until this deploys. A later migration drops
-- them.
--
-- EF-only, additive. Rollback: drop the four functions, the four columns and
-- the two config columns; restate partner_code_renews from 20270126094500
-- and wallet_reconcile_run from 20270202000000.

-- ── 1. The facts ───────────────────────────────────────────────────────────

alter table public.partner_commissions
  add column if not exists final_at timestamptz,
  add column if not exists available_on timestamptz,
  add column if not exists disputed_at timestamptz,
  add column if not exists payout_id uuid references public.payouts (id) on delete restrict;

create index if not exists partner_commissions_payout_idx
  on public.partner_commissions (payout_id) where payout_id is not null;

comment on column public.partner_commissions.final_at is
  'When the purchase became final: the place is created and its plan given or refunded, or the Premier days are given. Null: not yet.';
comment on column public.partner_commissions.available_on is
  'When Stripe makes the buyer''s money available to Mesita (the charge''s balance transaction, available_on). Read from Stripe, never a guess. Null: not read yet.';
comment on column public.partner_commissions.disputed_at is
  'When the dispute now open on the buyer''s charge began. Null: none open. A lost one takes the commission back whole; a won one clears this.';
comment on column public.partner_commissions.payout_id is
  'The last payout that included it. It pays the commission only while that payout is sending or posted.';
comment on column public.partner_commissions.taken_back_cents is
  'How much of the commission a refund or a lost dispute took back; only goes up. What is kept is commission_cents less this.';
comment on column public.partner_commissions.status is
  'Not used since MESITA-7132 (always pending). Where a commission stands is partner_commission_standing.';
comment on column public.partner_commissions.stripe_transfer_id is
  'Not used since MESITA-7132: no commission is paid by a Stripe transfer.';
comment on table public.partner_commissions is
  'MESITA-5685, MESITA-7132: one row per purchase that used a referral code: the purchase, the code, what was paid, what the person earns, and the facts that say where it stands. The accounting record of Referrals. EF-only.';

-- ── 2. The numbers Pato sets ───────────────────────────────────────────────

alter table public.payout_config
  add column if not exists referral_min_usd_cents integer check (referral_min_usd_cents > 0),
  add column if not exists referral_wait_days integer check (referral_wait_days > 0);

comment on column public.payout_config.referral_min_usd_cents is
  'The least a payout of commissions earned in dollars may send, in cents. Null: no minimum. Pato has not set the number.';
comment on column public.payout_config.referral_wait_days is
  'Days a commission waits for disputes after the buyer''s money is available. Null: no extra wait. Pato has not set the number.';

-- ── 3. Where each commission stands ────────────────────────────────────────

create or replace function public.partner_commission_standing(p_livemode boolean, p_partner uuid default null)
 returns table (
   commission_id uuid,
   partner_id uuid,
   currency text,
   kept_cents integer,
   payout_id uuid,
   payable_at timestamptz,
   standing text
 )
 language sql
 stable
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select c.id, c.partner_id, c.currency,
         -- Already sent and disputed: taken off the next payout until the
         -- dispute is won.
         case when s.sent and c.disputed_at is not null then 0 else c.commission_cents - c.taken_back_cents end,
         c.payout_id, a.payable_at,
         case
           when s.sent then 'in_payout'
           when c.commission_cents <= c.taken_back_cents then 'void'
           when c.disputed_at is not null then 'on_hold'
           when c.final_at is null or a.payable_at is null or a.payable_at > now() then 'clearing'
           else 'payable'
         end
    from public.partner_commissions c
    left join public.payouts p on p.id = c.payout_id
    left join public.payout_config cfg on cfg.livemode = c.livemode
   cross join lateral (select coalesce(p.status in ('sending', 'posted'), false) as sent) s
   cross join lateral (select c.available_on + make_interval(days => coalesce(cfg.referral_wait_days, 0)) as payable_at) a
   where c.livemode = p_livemode
     and (p_partner is null or c.partner_id = p_partner)
     -- A row an old transfer paid is never paid again.
     and c.stripe_transfer_id is null;
$function$;

comment on function public.partner_commission_standing(boolean, uuid) is
  'MESITA-7132: where every commission stands in one Stripe mode (of one partner, or all): void, on_hold, clearing, payable or in_payout, worked out from the row''s facts and its payout. service_role only.';

-- ── 4. What a person is owed ───────────────────────────────────────────────

create or replace function public.referral_ledger(p_livemode boolean, p_partner uuid default null)
 returns table (
   partner_id uuid,
   currency text,
   unpaid_cents bigint,
   payable_cents bigint,
   sent_cents bigint,
   debt_cents bigint,
   pays uuid[],
   amount_cents bigint,
   below_minimum boolean
 )
 language sql
 stable
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with earned as (
    select s.partner_id, s.currency,
           coalesce(sum(s.kept_cents) filter (where s.standing <> 'in_payout'), 0) as unpaid,
           coalesce(sum(s.kept_cents) filter (where s.standing = 'payable'), 0) as payable,
           coalesce(sum(s.kept_cents) filter (where s.standing = 'in_payout'), 0) as kept_of_sent,
           array_agg(s.commission_id order by s.commission_id) filter (where s.standing = 'payable') as pays
      from public.partner_commission_standing(p_livemode, p_partner) s
     group by s.partner_id, s.currency
  ), sent as (
    select pt.id as partner_id, p.currency, sum(p.amount_cents) as cents
      from public.payouts p
      join public.payees y on y.id = p.payee_id
      join public.partners pt on pt.consumer_id = y.consumer_id
     where p.kind = 'referral' and p.livemode = p_livemode and p.status in ('sending', 'posted')
       and (p_partner is null or pt.id = p_partner)
     group by pt.id, p.currency
  )
  select e.partner_id, e.currency, e.unpaid::bigint, e.payable::bigint,
         coalesce(s.cents, 0)::bigint,
         (coalesce(s.cents, 0) - e.kept_of_sent)::bigint,
         coalesce(e.pays, '{}'::uuid[]),
         a.amount::bigint,
         coalesce(e.currency = 'usd' and a.amount > 0 and a.amount < cfg.referral_min_usd_cents, false)
    from earned e
    left join sent s on s.partner_id = e.partner_id and s.currency = e.currency
    left join public.payout_config cfg on cfg.livemode = p_livemode
   cross join lateral (
     select case when e.pays is null then 0
                 else greatest(0, e.payable - (coalesce(s.cents, 0) - e.kept_of_sent)) end as amount
   ) a;
$function$;

comment on function public.referral_ledger(boolean, uuid) is
  'MESITA-7132: one row per partner and currency in one Stripe mode. unpaid_cents: kept and not sent. payable_cents: of it, what can be paid now. sent_cents: payouts sending or posted. debt_cents: sent less what is kept of the commissions those payouts paid; above zero the person owes it, below zero Mesita does. pays and amount_cents: the next payout, the debt taken off. service_role only.';

-- ── 5. Opening the payout ──────────────────────────────────────────────────

-- Answers what payout_open answers, or without writing anything:
--   {"code": "nothing_ready"}    no commission can be paid, or what is owed
--                                back takes all of it
--   {"code": "below_minimum"}    under the least a payout may send
--   {"code": "changed"}          the commissions or the amount are not what
--                                the caller counted: count again
create or replace function public.referral_payout_open(
  p_request_id uuid,
  p_consumer_id uuid,
  p_livemode boolean,
  p_kind text,
  p_pays uuid[],
  p_amount_cents integer,
  p_currency text,
  p_pressed_by uuid
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_partner uuid;
  v_next record;
  v_pays uuid[];
  v_answer jsonb;
begin
  if p_kind is distinct from 'referral' then
    raise exception 'referral_payout_open pays commissions only' using errcode = '22023';
  end if;
  select array_agg(distinct x order by x) into v_pays from unnest(p_pays) x;

  -- payout_open's lock, taken first: one person, one payout at a time.
  perform 1 from public.payees where consumer_id = p_consumer_id and livemode = p_livemode for update;

  -- A press that already opened one, or commissions a payout already holds:
  -- payout_open answers that payout.
  if exists (select 1 from public.payouts p where p.request_id = p_request_id)
     or exists (
       select 1 from public.payouts p
         join public.payees y on y.id = p.payee_id
        where y.consumer_id = p_consumer_id and p.livemode = p_livemode
          and p.kind = 'referral' and p.status <> 'canceled' and p.pays && v_pays
     ) then
    return public.payout_open(p_request_id, p_consumer_id, p_livemode, p_kind, p_pays, p_amount_cents, p_currency, p_pressed_by);
  end if;

  -- The rows are locked, then counted: a refund that lands now waits, and is
  -- taken off the next payout.
  select id into v_partner from public.partners where consumer_id = p_consumer_id;
  perform 1 from public.partner_commissions
    where partner_id = v_partner and livemode = p_livemode and currency = p_currency
    order by id for update;
  select l.* into v_next from public.referral_ledger(p_livemode, v_partner) l
   where v_partner is not null and l.currency = p_currency;
  if not found or v_next.amount_cents <= 0 then
    return jsonb_build_object('code', 'nothing_ready');
  end if;
  if v_next.pays is distinct from v_pays or v_next.amount_cents is distinct from p_amount_cents::bigint then
    return jsonb_build_object('code', 'changed');
  end if;
  if v_next.below_minimum then
    return jsonb_build_object('code', 'below_minimum');
  end if;

  v_answer := public.payout_open(p_request_id, p_consumer_id, p_livemode, p_kind, p_pays, p_amount_cents, p_currency, p_pressed_by);
  if v_answer ->> 'result' = 'opened' then
    update public.partner_commissions
       set payout_id = (v_answer -> 'payout' ->> 'id')::uuid, updated_at = now()
     where id = any (v_pays);
  end if;
  return v_answer;
end;
$function$;

comment on function public.referral_payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid) is
  'MESITA-7132: opens one payout for all of a person''s payable commissions in one currency and one Stripe mode, and links them to it. Counts the rows itself and refuses (changed) when the caller counted something else. Otherwise payout_open''s arguments, answer and refusals. Sends nothing.';

-- ── 6. What the cron looks at ──────────────────────────────────────────────

create or replace function public.partner_commissions_to_step(p_livemode boolean, p_limit integer)
 returns setof public.partner_commissions
 language sql
 stable
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select c.*
    from public.partner_commissions c
   where c.livemode = p_livemode
     and c.commission_cents > c.taken_back_cents
     and c.stripe_transfer_id is null
     and (c.final_at is null or c.available_on is null
          -- A dispute takes weeks: its answer normally comes by event.
          or (c.disputed_at is not null and c.updated_at < now() - interval '1 hour'))
   -- Every step writes updated_at, so a row that waits goes to the back.
   order by c.updated_at, c.id
   limit greatest(coalesce(p_limit, 100), 1);
$function$;

comment on function public.partner_commissions_to_step(boolean, integer) is
  'MESITA-7132: the commissions whose facts can still change by themselves: the purchase is not final, Stripe''s available date is not read, or a dispute is open. The one looked at longest ago first. service_role only.';

revoke all on function public.partner_commission_standing(boolean, uuid) from public, anon, authenticated;
revoke all on function public.referral_ledger(boolean, uuid) from public, anon, authenticated;
revoke all on function public.referral_payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid) from public, anon, authenticated;
revoke all on function public.partner_commissions_to_step(boolean, integer) from public, anon, authenticated;
grant execute on function public.partner_commission_standing(boolean, uuid) to service_role;
grant execute on function public.referral_ledger(boolean, uuid) to service_role;
grant execute on function public.referral_payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid) to service_role;
grant execute on function public.partner_commissions_to_step(boolean, integer) to service_role;

-- ── 7. A code that earned renews ───────────────────────────────────────────
-- 20270126094500's rule; "earned" reads the facts instead of the status.

create or replace function public.partner_code_renews(p_code text)
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select exists (
    select 1
      from public.partner_codes c
      join public.partners p on p.id = c.partner_id
     where c.code = p_code
       and c.deactivated_at is null
       and p.deactivated_at is null
       -- MESITA-5934: a renewal is at most 30 days late.
       and c.expires_at > now() - interval '30 days'
       -- The partner moved on: a newer code is theirs, the old one ends.
       and not exists (
         select 1 from public.partner_codes n
          where n.partner_id = c.partner_id and n.created_at > c.created_at
       )
       -- At least one purchase in its last 12 months still earns something.
       and exists (
         select 1 from public.partner_commissions m
          where m.partner_id = c.partner_id
            and m.code = c.code
            and m.commission_cents > m.taken_back_cents
            and m.disputed_at is null
            and m.created_at >= c.expires_at - interval '12 months'
            and m.created_at < c.expires_at
       )
  );
$function$;

revoke all on function public.partner_code_renews(text) from public, anon, authenticated;
grant execute on function public.partner_code_renews(text) to service_role;

comment on function public.partner_code_renews(text) is
  'MESITA-5784, MESITA-5934, MESITA-7132: whether this code renews at its expires_at: not deactivated, less than 30 days past its date, its owner still in Referrals with no newer code, and at least one purchase in the 12 months before expires_at whose commission is not all taken back and not disputed. The one rule partner_codes_roll, the checkout''s check and the consoles share. service_role only.';

-- ── 8. The nightly money check ─────────────────────────────────────────────
-- 20270202000000's body with the referral checks read from the ledger. The
-- third one, partner_take_back_stuck, is gone: a take-back is one write now,
-- so it cannot stick.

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
    elsif new.subject_kind = 'referrer' then
      new.livemode := (new.detail ->> 'livemode')::boolean;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function internal.wallet_reconcile_findings_livemode() from public, anon, authenticated;

create or replace function public.wallet_reconcile_run()
 returns table(run_check text, run_ok boolean, run_found integer, run_error text)
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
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
    'credit_on_unpaid_purchase'
  ] loop
    begin
      with hits as (
        select 'ledger'::text as kind, md5(coalesce(e.consumer_id::text, 'deleted') || e.commerce_account_id::text || e.currency || e.livemode::text)::uuid as sid,
               jsonb_build_object('consumer_id', e.consumer_id, 'place_id', e.place_id,
                                  'commerce_account_id', e.commerce_account_id, 'currency', e.currency,
                                  'livemode', e.livemode, 'balance_cents', sum(e.amount_cents)) as detail
          from public.wallet_entries e
         where v_check = 'negative_balance'
         -- MESITA-7123: per Commerce account, so one's credit never hides another's debt.
         group by e.consumer_id, e.place_id, e.commerce_account_id, e.currency, e.livemode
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
        -- MESITA-7132: a referrer was paid more than they earned in one
        -- currency, and everything still to be paid to them is in another,
        -- so no payout can take it back.
        select 'referrer', md5(l.partner_id::text || l.currency || m.livemode::text)::uuid,
               jsonb_build_object('partner_id', l.partner_id, 'currency', l.currency, 'livemode', m.livemode,
                                  'owed_cents', l.debt_cents, 'other_currencies', o.currencies)
          from (values (false), (true)) m (livemode)
          cross join lateral public.referral_ledger(m.livemode) l
          join lateral (
            select jsonb_agg(x.currency order by x.currency) as currencies
              from public.referral_ledger(m.livemode, l.partner_id) x
             where x.currency <> l.currency and x.unpaid_cents > 0
          ) o on o.currencies is not null
         where v_check = 'partner_debt_other_currency'
           and l.debt_cents > 0 and l.unpaid_cents = 0
        union all
        -- MESITA-7132: commissions Mesita owes that no press of Pay can send:
        -- the person's account is gone, or the money is a difference owed on
        -- payouts already sent with no commission left to carry it.
        select 'referrer', md5(l.partner_id::text || l.currency || m.livemode::text)::uuid,
               jsonb_build_object('partner_id', l.partner_id, 'currency', l.currency, 'livemode', m.livemode,
                                  'owed_cents', l.unpaid_cents - l.debt_cents,
                                  'why', case when p.consumer_id is null then 'no_account' else 'no_commission_left' end)
          from (values (false), (true)) m (livemode)
          cross join lateral public.referral_ledger(m.livemode) l
          join public.partners p on p.id = l.partner_id
         where v_check = 'partner_commission_held'
           and l.unpaid_cents - l.debt_cents > 0
           and (p.consumer_id is null or l.unpaid_cents = 0)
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
