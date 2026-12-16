-- MESITA-5413 — the nightly money check: its tables are EF-only, a clean
-- purchase raises nothing, a broken ledger raises the right findings, a rerun
-- does not duplicate them, and every check writes a run row.

begin;

create extension if not exists pgtap with schema public;

select plan(9);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5413');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5413');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000005413', 'mesita-5413-probe', 'active', 'generating', 'MXN', 'Reconcile Probe');
update public.place_google set google_name = 'Reconcile Probe' where place_id = '00000000-0000-4000-8000-000000005413';

-- ━━━ EF-only ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select bool_and(c.relrowsecurity) from pg_class c
    where c.oid in ('public.wallet_money_issue_resolutions'::regclass, 'public.wallet_reconcile_runs'::regclass,
                    'public.wallet_reconcile_findings'::regclass))
    and not has_table_privilege('authenticated', 'public.wallet_reconcile_findings', 'SELECT')
    and not has_table_privilege('anon', 'public.wallet_money_issue_resolutions', 'INSERT')
    and not has_function_privilege('authenticated', 'public.wallet_reconcile_run()', 'EXECUTE'),
  'the three money-issue tables have RLS on, and clients can touch neither them nor the check'
);

-- ━━━ A clean purchase raises nothing ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values ('00000000-0000-4000-8000-0000000d5413', '00000000-0000-4000-8000-0000000a5413',
        '00000000-0000-4000-8000-000000005413', 100000, 'mxn', 'open', 'acct_test_5413',
        'voucher_1000', 15000, 5000, 'cs_test_5413_a');
select wallet_credit_purchase('00000000-0000-4000-8000-0000000d5413', 'pi_test_5413_a', now() - interval '1 minute');

-- A paid purchase with no credit on the ledger: purchase_credit_sum.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id,
                                     stripe_payment_intent_id, paid_at)
values ('00000000-0000-4000-8000-0000000e5413', '00000000-0000-4000-8000-0000000a5413',
        '00000000-0000-4000-8000-000000005413', 10000, 'mxn', 'paid', 'acct_test_5413',
        'voucher_200', 1000, 500, 'cs_test_5413_b', 'pi_test_5413_b', now());

-- A reversal bigger than the guest's credit: negative_balance.
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, livemode, available_at, purchase_id)
values ('00000000-0000-4000-8000-0000000a5413', '00000000-0000-4000-8000-000000005413', 'reversal', -200000, 'mxn', false, now(),
        '00000000-0000-4000-8000-0000000e5413');

create temp table first_run as select * from public.wallet_reconcile_run();

select is((select count(*)::int from first_run), 8, 'the run reports all eight checks');
select ok((select bool_and(run_ok) from first_run), 'every check ran without an error');
select is((select count(*)::int from public.wallet_reconcile_runs where ok and check_key <> 'cron_http_failed'), 8, 'one ok run row per check');

select ok(
  not exists (select 1 from public.wallet_reconcile_findings
               where check_key = 'purchase_credit_sum' and subject_id = '00000000-0000-4000-8000-0000000d5413'),
  'a purchase credited normally raises nothing'
);

select ok(
  exists (select 1 from public.wallet_reconcile_findings
           where check_key = 'purchase_credit_sum' and subject_id = '00000000-0000-4000-8000-0000000e5413'),
  'a paid purchase with no credit is found'
);

select ok(
  exists (select 1 from public.wallet_reconcile_findings
           where check_key = 'negative_balance'
             and detail ->> 'consumer_id' = '00000000-0000-4000-8000-0000000a5413'
             and (detail ->> 'balance_cents')::int = 115000 - 200000),
  'a guest whose credit at the place went below zero is found, with the balance'
);

-- ━━━ A rerun updates, never duplicates ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select * from public.wallet_reconcile_run();

select is(
  (select count(*)::int from public.wallet_reconcile_findings
    where check_key = 'purchase_credit_sum' and subject_id = '00000000-0000-4000-8000-0000000e5413'),
  1,
  'running again keeps one finding per check and subject'
);

select is((select count(*)::int from public.wallet_reconcile_runs where check_key <> 'cron_http_failed'), 16, 'the second run adds eight more run rows');

select * from finish();
rollback;
