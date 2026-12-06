-- MESITA-6202 — the owner's "cash received" on a bill whose clock ran out
-- never fails with a 500. pay_bill_cash_receive:
--   · refuses 'ended' when the bill is accepted, its payment is not going
--     through (charging_at null) and its deadline has passed, as
--     pay_bill_receive does;
--   · answers 'expired' (not an exception) when the settle cron already
--     released the bill's hold, which pay_bill_pay reports as 'released';
--   · and still receives a bill whose hold is open and whose clock runs.
-- A refused call writes nothing: the bill stays accepted, charging_at null.
-- (The same call racing the timer: pay_bill_cash_receive_expired_concurrent.)

begin;

create extension if not exists pgtap with schema public;

select plan(10);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a6203'), ('00000000-0000-4000-8000-0000000b6203'),
  ('00000000-0000-4000-8000-0000000c6203');
insert into public.consumers (id, first_name) values
  ('00000000-0000-4000-8000-0000000a6203', 'Ana'),
  ('00000000-0000-4000-8000-0000000b6203', 'Beto'),
  ('00000000-0000-4000-8000-0000000c6203', 'Cata');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000016203', 'mesita-6203-cash', 'active', 'generating', 'MXN', 'Cash Probe');

-- Three accepted cash bills of MX$100.00, one per guest; each deadline is the
-- default, ten minutes from now.
insert into public.pay_bills (id, consumer_id, place_id, livemode, currency, status, bill_cents, tip_cents, quote,
                              tender, credit_cents, cash_cents, card_cents, held_at, staff_key_hash, expires_at)
select b, g, '00000000-0000-4000-8000-000000016203', false, 'mxn', 'accepted', 10000, 0, '{}'::jsonb,
       'cash', 0, 10000, 0, now(), repeat('a', 64), now() + interval '1 hour'
  from (values
    ('00000000-0000-4000-8000-0000000d6203'::uuid, '00000000-0000-4000-8000-0000000a6203'::uuid),
    ('00000000-0000-4000-8000-0000000e6203'::uuid, '00000000-0000-4000-8000-0000000b6203'::uuid),
    ('00000000-0000-4000-8000-0000000f6203'::uuid, '00000000-0000-4000-8000-0000000c6203'::uuid)) v(b, g);

-- The hold each guest's accepted bill took: B's was released by the settle
-- cron (failed), C's is still open.
insert into public.wallet_payments (consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents, tip_cents,
                                    currency, status, request_id, livemode, expires_at, part, bill_id, stripe_error)
select g, '00000000-0000-4000-8000-000000016203', 10000, 0, 0, 10000, 0,
       'mxn', s, b, false, now() + interval '1 hour', 'outside', b, case when s = 'failed' then 'guest_expired' end
  from (values
    ('00000000-0000-4000-8000-0000000b6203'::uuid, '00000000-0000-4000-8000-0000000e6203'::uuid, 'failed'),
    ('00000000-0000-4000-8000-0000000c6203'::uuid, '00000000-0000-4000-8000-0000000f6203'::uuid, 'open')) v(g, b, s);

-- ── A: the clock ran out (called an hour on), nothing going through ──
select is(public.pay_bill_cash_receive('00000000-0000-4000-8000-0000000d6203', '00000000-0000-4000-8000-000000016203', 10000,
                                       now() + interval '1 hour') ->> 'code', 'ended',
  'past its deadline with no payment going through: refused ended');
select is((select status || '|' || coalesce(charging_at::text, 'null') from public.pay_bills where id = '00000000-0000-4000-8000-0000000d6203'),
  'accepted|null', 'the refused call wrote nothing');

-- ── B: the hold was released under it, the clock still runs ──
select is(public.pay_bill_cash_receive('00000000-0000-4000-8000-0000000e6203', '00000000-0000-4000-8000-000000016203', 10000) ->> 'code',
  'expired', 'a released hold answers expired, not an exception');
select is((select status || '|' || coalesce(charging_at::text, 'null') from public.pay_bills where id = '00000000-0000-4000-8000-0000000e6203'),
  'accepted|null', 'and writes nothing');

-- ── C: the hold is open and the clock runs: received ──
select is(public.pay_bill_cash_receive('00000000-0000-4000-8000-0000000f6203', '00000000-0000-4000-8000-000000016203', 9999) ->> 'code',
  'amount_changed', 'the wrong amount is still refused');
select is(public.pay_bill_cash_receive('00000000-0000-4000-8000-0000000f6203', '00000000-0000-4000-8000-000000016203', 10000) ->> 'outcome',
  'received', 'a live bill with an open hold is received');
select is((select status from public.pay_bills where id = '00000000-0000-4000-8000-0000000f6203'), 'paid', 'and reads paid');
select is(public.pay_bill_cash_receive('00000000-0000-4000-8000-0000000f6203', '00000000-0000-4000-8000-000000016203', 10000) ->> 'outcome',
  'already', 'a second receive replays');

-- ── The other doors keep their answers ──
select is(public.pay_bill_cash_receive('00000000-0000-4000-8000-0000000f6203', '00000000-0000-4000-8000-000000026203', 10000) ->> 'code',
  'forbidden', 'another place cannot receive it');
select is(public.pay_bill_cash_receive('00000000-0000-4000-8000-0000000a0000', '00000000-0000-4000-8000-000000016203', 10000) ->> 'code',
  'not_found', 'a bill that is not there is not found');

select * from finish();
rollback;
