-- MESITA-5964 — the money ledger (wallet_entries) refuses DELETE and
-- TRUNCATE, directly or through a TRUNCATE ... CASCADE, unless mesita.reset
-- is on; admin_reset_database turns it on for its own call only, so the
-- reset still empties the ledger and the flag does not outlive the call.
--
-- The last block RUNS the wipe. This file is one transaction that rolls back.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

select has_trigger('public', 'wallet_entries', 'wallet_entries_refuse_delete', 'wallet_entries has its BEFORE DELETE guard');
select has_trigger('public', 'wallet_entries', 'wallet_entries_refuse_truncate', 'wallet_entries has its BEFORE TRUNCATE guard');
select ok(
  (select p.prosrc like '%set_config(''mesita.reset'', ''on'', true)%'
     from pg_proc p
    where p.oid = 'public.admin_reset_database()'::regprocedure),
  'admin_reset_database turns mesita.reset on for its truncate (a CREATE OR REPLACE must keep the set_config)'
);

insert into public.super_admins (email)
  select 'ledger-guard-probe@mesita.test'
   where not exists (select 1 from public.super_admins);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015964', 'mesita-5964-probe', 'active', 'generating', 'MXN', 'Ledger Guard Probe');
insert into auth.users (id) values ('00000000-0000-4000-8000-00000c015964');
insert into public.consumers (id) values ('00000000-0000-4000-8000-00000c015964');
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, stripe_account_id, status, paid_at, livemode)
  values ('00000000-0000-4000-8000-0000000a5964', '00000000-0000-4000-8000-00000c015964', '00000000-0000-4000-8000-000000015964',
          10000, 'mxn', 'acct_test5964', 'paid', now(), false);
insert into public.wallet_entries (id, consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode)
  values ('00000000-0000-4000-8000-0000000e5964', '00000000-0000-4000-8000-00000c015964', '00000000-0000-4000-8000-000000015964',
          'voucher', 10000, 'mxn', '00000000-0000-4000-8000-0000000a5964', false);

-- ━━━ outside the reset, the ledger keeps every row ━━━

select throws_ok(
  $$delete from public.wallet_entries where id = '00000000-0000-4000-8000-0000000e5964'$$,
  '55000', null,
  'a DELETE on wallet_entries raises'
);
-- A bare TRUNCATE is stopped by Postgres first (wallet_entry_lines points at
-- the ledger); the guard's trigger answers the forms below.
select throws_ok(
  $$truncate table public.wallet_entries$$,
  '0A000', null,
  'a bare TRUNCATE of wallet_entries raises'
);
select throws_ok(
  $$truncate table public.wallet_entries, public.wallet_entry_lines$$,
  '55000', null,
  'a TRUNCATE naming the ledger among other tables raises'
);
select throws_like(
  $$truncate table public.wallet_purchases cascade$$,
  '%wallet_entries is append-only: TRUNCATE refused%',
  'a TRUNCATE ... CASCADE that reaches wallet_entries raises'
);
select ok(
  exists (select 1 from public.wallet_entries where id = '00000000-0000-4000-8000-0000000e5964'),
  'the refused statements left the entry in place'
);

-- A one-off cleanup says so in its own transaction; the delete then goes
-- through.
select set_config('mesita.reset', 'on', true);
delete from public.wallet_entries where id = '00000000-0000-4000-8000-0000000e5964';
select is_empty(
  $$select 1 from public.wallet_entries where id = '00000000-0000-4000-8000-0000000e5964'$$,
  'with mesita.reset on in the transaction, a DELETE goes through'
);
select set_config('mesita.reset', 'off', true);
insert into public.wallet_entries (id, consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode)
  values ('00000000-0000-4000-8000-0000000e5965', '00000000-0000-4000-8000-00000c015964', '00000000-0000-4000-8000-000000015964',
          'voucher', 10000, 'mxn', '00000000-0000-4000-8000-0000000a5964', false);

-- ━━━ the reset empties the ledger, and the flag ends with the call ━━━

set constraints all immediate;

create temp table r as select public.admin_reset_database() as r;

select is((select r->>'ok' from r), 'true', 'the admin reset runs with a ledger entry present');
select is_empty($$select 1 from public.wallet_entries$$, 'the admin reset emptied wallet_entries');
select ok(
  coalesce(current_setting('mesita.reset', true), '') <> 'on',
  'mesita.reset is not on once admin_reset_database returns'
);
select throws_ok(
  $$truncate table public.wallet_entries, public.wallet_entry_lines$$,
  '55000', null,
  'after the reset, a TRUNCATE of wallet_entries raises again'
);

select * from finish();

rollback;
