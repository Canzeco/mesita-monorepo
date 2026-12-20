-- MESITA-5875 — a bill paid and a purchase opened at one place wait on one
-- lock. wallet_open_purchase checks "no paid bill here" under the place's
-- `wallet_purchase_cap` advisory lock; pay_bill_pay (the one door that sets a
-- bill paid) now takes the same lock before it writes, even for a cash bill
-- that writes no ledger entry (the case the entry trigger never locked).
-- Two transactions that take one transaction-scoped advisory lock run one
-- after the other, so the check reads the bill either before it exists as
-- paid and the bill waits, or after it committed.

begin;

create extension if not exists pgtap with schema public;

select plan(6);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5875');
insert into public.consumers (id, first_name) values ('00000000-0000-4000-8000-0000000a5875', 'Guest');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015875', 'mesita-5875-lock', 'active', 'generating', 'MXN', 'Lock Probe');

-- An accepted cash bill: no credit, no cash over the tip, so no cashback and
-- no payment row: paying it writes no wallet entry.
insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, bill_cents, tip_cents, quote,
                              tender, credit_cents, cash_cents, card_cents, held_at, staff_key_hash, expires_at)
values ('00000000-0000-4000-8000-0000000b5875', '00000000-0000-4000-8000-0000000a5875',
        '00000000-0000-4000-8000-000000015875', false, 'mxn', 'accepted', 10000, 0, '{}'::jsonb,
        'cash', 0, 0, 0, now(), repeat('a', 64), now() + interval '1 hour');

-- True when this session holds the place's buy lock (a bigint advisory key
-- shows in pg_locks as its high and low 32 bits).
create function pg_temp.holds_place_lock() returns boolean language sql as $$
  with k as (select hashtextextended('wallet_purchase_cap:' || '00000000-0000-4000-8000-000000015875', 0) as key)
  select exists (
    select 1 from pg_locks l, k
     where l.pid = pg_backend_pid() and l.locktype = 'advisory' and l.granted and l.objsubid = 1
       and l.classid::bigint = ((k.key >> 32) & 4294967295)
       and l.objid::bigint = (k.key & 4294967295));
$$;

select is(pg_temp.holds_place_lock(), false, 'before the bill is paid this session holds no place lock');

select is(public.pay_bill_pay('00000000-0000-4000-8000-0000000b5875') ->> 'outcome', 'closed', 'the cash bill is paid');

select is((select status from public.pay_bills where id = '00000000-0000-4000-8000-0000000b5875'), 'paid', 'the bill reads paid');

select is((select count(*)::integer from public.wallet_entries where place_id = '00000000-0000-4000-8000-000000015875'), 0,
  'paying it wrote no wallet entry: the entry trigger never ran');

select is(pg_temp.holds_place_lock(), true,
  'pay_bill_pay took the place''s wallet_purchase_cap lock, held to commit');

select ok(
  pg_get_functiondef('public.wallet_open_purchase(jsonb, jsonb, bigint)'::regprocedure)
    like '%pg_advisory_xact_lock(hashtextextended(''wallet_purchase_cap:'' || v_place::text, 0))%',
  'wallet_open_purchase''s first-timer check reads under the same lock');

select * from finish();
rollback;
