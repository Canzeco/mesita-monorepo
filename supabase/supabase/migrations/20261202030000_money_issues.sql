-- MESITA-5413: money safety. Pato, 2026-12-01: payments and credit balances
-- always reconcile, and a failed transaction is fixable from Admin without
-- touching the database.
--
-- Three tables, all Edge-Function-only (RLS on, no client grants):
--
--   wallet_money_issue_resolutions — Admin › Money issues "Mark resolved".
--     One row per resolved purchase, payment or reconcile finding, with who
--     and why. A separate table so no wallet status constraint changes: a
--     resolved needs_review purchase keeps its status; the list hides it.
--
--   wallet_reconcile_runs — one row per check per nightly run (ok or the
--     error). A finding is shown as "cleared" only after a later successful
--     run of the same check, so a check that crashed never reads as clean.
--
--   wallet_reconcile_findings — one row per (check, subject). A rerun that
--     still fails bumps last_seen_at instead of inserting again.

create table if not exists public.wallet_money_issue_resolutions (
  id uuid primary key default gen_random_uuid(),
  subject_kind text not null check (subject_kind in ('purchase', 'payment', 'finding')),
  subject_id uuid not null,
  resolved_at timestamptz not null default now(),
  resolved_by uuid,
  note text not null check (length(btrim(note)) between 1 and 500),
  unique (subject_kind, subject_id)
);

comment on table public.wallet_money_issue_resolutions is
  'MESITA-5413: Admin › Money issues "Mark resolved". One row per resolved purchase, payment or reconcile finding. Written only by admin-web-resolve-money-issue.';

create table if not exists public.wallet_reconcile_runs (
  id uuid primary key default gen_random_uuid(),
  check_key text not null,
  ran_at timestamptz not null default now(),
  ok boolean not null,
  found integer not null default 0,
  error text
);

create index if not exists wallet_reconcile_runs_check_idx on public.wallet_reconcile_runs (check_key, ran_at desc);

comment on table public.wallet_reconcile_runs is
  'MESITA-5413: one row per reconcile check per run of supabase-cron-reconcile-wallet. ok=false carries the error; Money issues shows "Check X failed to run at T".';

create table if not exists public.wallet_reconcile_findings (
  id uuid primary key default gen_random_uuid(),
  check_key text not null,
  subject_kind text not null,
  subject_id uuid not null,
  detail jsonb not null default '{}'::jsonb,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (check_key, subject_kind, subject_id)
);

create index if not exists wallet_reconcile_findings_seen_idx on public.wallet_reconcile_findings (last_seen_at desc);

comment on table public.wallet_reconcile_findings is
  'MESITA-5413: one row per failing (check, subject). A finding is open while its check''s latest successful run still saw it (last_seen_at >= that run''s ran_at) and no resolution row exists; cleared once a later successful run no longer sees it.';

alter table public.wallet_money_issue_resolutions enable row level security;
alter table public.wallet_reconcile_runs enable row level security;
alter table public.wallet_reconcile_findings enable row level security;

revoke all on public.wallet_money_issue_resolutions from anon, authenticated;
revoke all on public.wallet_reconcile_runs from anon, authenticated;
revoke all on public.wallet_reconcile_findings from anon, authenticated;

-- wallet_reconcile_run(): the nightly checks, one at a time. Each check runs
-- in its own sub-block: an error is recorded as a failed run (ok=false) and
-- the next check still runs. Findings are upserted on (check_key, subject),
-- so a rerun bumps last_seen_at. Returns one row per check for the cron log.
--
--   negative_balance      a guest's ledger at a place sums below zero
--   purchase_credit_sum   a paid purchase's prepay/voucher/bonus entries do
--                         not add up to its price + bonus
--   duplicate_intent      one Stripe PaymentIntent on two purchases outside
--                         one basket, or on two payments
--   refund_over_charge    refunded more than was charged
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
    'duplicate_intent', 'refund_over_charge'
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
  'MESITA-5413: runs the four nightly wallet checks, each isolated; writes wallet_reconcile_runs and upserts wallet_reconcile_findings. Called by supabase-cron-reconcile-wallet.';

-- Nightly at 09:00 UTC (03:00 in Monterrey).
select cron.unschedule(jobid) from cron.job where jobname = 'reconcile-wallet';
select cron.schedule(
  'reconcile-wallet',
  '0 9 * * *',
  $$ select net.http_post(
       url := 'https://yjalywfzdelacdzccpgb.supabase.co/functions/v1/supabase-cron-reconcile-wallet',
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'scheduler_service_role_key'),
         'X-Internal-Caller', 'pg_cron'),
       body := '{}'::jsonb,
       timeout_milliseconds := 60000) $$
);

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'reconcile-wallet') then
    raise exception 'MESITA-5413: cron job reconcile-wallet was not created';
  end if;
end $$;
