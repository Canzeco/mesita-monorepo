-- MESITA-7129 — paying a person: EF-only tables, and payout_open opens one
-- payout per thing paid, only while everything that must be true is true.

begin;

create extension if not exists pgtap with schema public;

select plan(27);

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000a0' || p_n::text || '7129')::uuid; $$;
create function pg_temp.thing(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000c0' || p_n::text || '7129')::uuid; $$;
create function pg_temp.press(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000d0' || p_n::text || '7129')::uuid; $$;
-- One press of Pay in test mode: press n, for guest g, paying these things.
create function pg_temp.pay(p_press integer, p_guest integer, p_things integer[], p_cents integer default 5000,
                            p_kind text default 'refund', p_livemode boolean default false)
returns jsonb language sql as $$
  select public.payout_open(pg_temp.press(p_press), pg_temp.guest(p_guest), p_livemode, p_kind,
    (select array_agg(pg_temp.thing(t)) from unnest(p_things) t), p_cents, 'mxn', pg_temp.guest(9)); $$;
create function pg_temp.flag(p_on boolean) returns void language sql as $$
  update public.app_config set feature_flags = feature_flags || jsonb_build_object('global_payouts', p_on) where id = 1; $$;

insert into auth.users (id) select pg_temp.guest(g) from generate_series(1, 3) g;
insert into public.consumers (id) select pg_temp.guest(g) from generate_series(1, 3) g on conflict do nothing;
insert into public.payees (consumer_id, livemode, stripe_recipient_id, stripe_payout_method_id, ready) values
  (pg_temp.guest(1), false, 'acct_7129a', 'bank_1', true),
  (pg_temp.guest(2), false, 'acct_7129b', null, false);

-- ━━━ Access ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select bool_and(c.relrowsecurity) from pg_class c
     where c.oid in ('public.payees'::regclass, 'public.payouts'::regclass, 'public.payout_config'::regclass))
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('payees', 'payouts', 'payout_config')),
  'the three tables have RLS on and no policy'
);
select ok(
  not exists (
    select 1
      from unnest(array['anon', 'authenticated']) r,
           unnest(array['public.payees', 'public.payouts', 'public.payout_config']) t,
           unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege(r, t, p)),
  'a client role can read or write none of them'
);
select ok(
  not exists (
    select 1 from unnest(array['anon', 'authenticated']) r
     where has_function_privilege(r, 'public.payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid)', 'execute')),
  'a client role cannot open a payout'
);

-- ━━━ It ships off ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select count(*)::int from public.payout_config
    where refund_account is not null or referral_account is not null or bank_change_wait_days is not null),
  0, 'no financial account and no wait is set'
);
select pg_temp.flag(false);
select is(pg_temp.pay(1, 1, '{1}'), '{"code": "not_available"}'::jsonb, 'nothing opens with the flag off');
select pg_temp.flag(true);
select is(pg_temp.pay(1, 1, '{1}'), '{"code": "not_set_up"}'::jsonb, 'nothing opens with no financial account');
select throws_ok(
  $$ update public.payout_config set refund_account = 'fa_same', referral_account = 'fa_same' where livemode = false $$,
  '23514', null, 'Refunds money and Mesita''s own money are never one account'
);
update public.payout_config set refund_account = 'fa_refunds' where livemode = false;
select is(pg_temp.pay(1, 1, '{1}', 5000, 'referral'), '{"code": "not_set_up"}'::jsonb, 'a commission never leaves from the Refunds account');
select is(pg_temp.pay(1, 2, '{1}'), '{"code": "needs_bank"}'::jsonb, 'a person Stripe cannot pay is not paid');
select is(pg_temp.pay(1, 3, '{1}'), '{"code": "needs_bank"}'::jsonb, 'nor one who never added a bank account');
select is((select count(*)::int from public.payouts), 0, 'and no row was written');

-- ━━━ One payout per thing ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table opened as select pg_temp.pay(1, 1, '{1,2}') r;
select is((select r ->> 'result' from opened), 'opened', 'a press opens a payout');
select is(
  (select (r -> 'payout' ->> 'status') || ' ' || (r -> 'payout' ->> 'financial_account') || ' ' || (r -> 'payout' ->> 'stripe_payout_method_id') from opened),
  'sending fa_refunds bank_1', 'it is sending, from the Refunds account to the bank account in use'
);
select is(
  (select pg_temp.pay(1, 1, '{2,1}') -> 'payout' ->> 'id'), (select r -> 'payout' ->> 'id' from opened),
  'the same press again answers the same payout'
);
select is(pg_temp.pay(1, 1, '{1,2}', 9000), '{"code": "request_reused"}'::jsonb, 'the same press with another amount is refused');
select is(
  (select (r ->> 'result') || ' ' || ((r -> 'payout' ->> 'id') = (select o.r -> 'payout' ->> 'id' from opened o))::text
     from (select pg_temp.pay(2, 1, '{2,3}') r) x),
  'taken true', 'another press for something already being paid answers that payout'
);
select is(pg_temp.pay(2, 1, '{3}') ->> 'result', 'opened', 'something else is its own payout');

update public.payouts set status = 'posted', posted_at = now(), stripe_payout_id = 'poi_1' where request_id = pg_temp.press(1);
select is(pg_temp.pay(3, 1, '{1}') ->> 'result', 'taken', 'something already paid is never paid again');
update public.payouts set status = 'needs_bank', posted_at = null, returned_at = now() where request_id = pg_temp.press(1);
select is(pg_temp.pay(3, 1, '{1}') ->> 'result', 'taken', 'nor while its returned payout still stands');
update public.payouts set status = 'canceled' where request_id = pg_temp.press(1);
select is(pg_temp.pay(3, 1, '{1}') ->> 'result', 'opened', 'once that one is canceled it can be paid again');
select is((select count(*)::int from public.payouts), 3, 'three payouts in all');

-- ━━━ A changed bank account ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.payees set bank_changed_at = now() - interval '1 day' where consumer_id = pg_temp.guest(1);
select is(pg_temp.pay(4, 1, '{4}') ->> 'result', 'opened', 'with no wait set, a changed bank account is paid at once');
update public.payout_config set bank_change_wait_days = 2 where livemode = false;
select is(pg_temp.pay(5, 1, '{5}') ->> 'code', 'bank_changed', 'with a wait, one changed inside it is not');
update public.payees set bank_changed_at = now() - interval '3 days' where consumer_id = pg_temp.guest(1);
select is(pg_temp.pay(5, 1, '{5}') ->> 'result', 'opened', 'and one changed before it is');

-- ━━━ Test and live never mix ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.pay(6, 1, '{6}', 5000, 'refund', true), '{"code": "needs_bank"}'::jsonb, 'a test payee is nobody in live mode');
select throws_ok(
  $$ update public.payouts set livemode = true where request_id = pg_temp.press(2) $$,
  '23503', null, 'a payout and its payee are always one mode'
);
select throws_ok(
  $$ update public.payouts set posted_at = now() where request_id = pg_temp.press(2) $$,
  '23514', null, 'only a posted payout has a paid date'
);

select * from finish();
rollback;
