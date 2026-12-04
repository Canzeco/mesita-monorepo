-- MESITA-4524 — every guest pay ticket ends: paid, or ended with one
-- end_reason. Credit is held while the accepted bill is live, spent once when
-- it is paid, freed when it ends. The guest's ✕ and the waiter's Receive race
-- for the row; the loser is refused. A ticket past its clock ends by the
-- timer. One open ticket per guest.
--
-- MESITA-5505: written against the ONE bill (MESITA-5452: pay_bills absorbs
-- guest_pay_attempts and pay_tabs). The pg_temp readers below are the only
-- lines that know where a bill's payment is stored.

begin;

create extension if not exists pgtap with schema public;

select plan(27);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a4524');
insert into public.consumers (id, first_name) values ('00000000-0000-4000-8000-0000000a4524', 'Ada');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000014524', 'mesita-4524-probe', 'active', 'generating', 'MXN', 'No Zombie Probe'),
  ('00000000-0000-4000-8000-000000024524', 'mesita-4524-probe-two', 'active', 'generating', 'MXN', 'No Zombie Probe Two');
update public.place_google set google_name = 'No Zombie Probe' where place_id = '00000000-0000-4000-8000-000000014524';
update public.place_google set google_name = 'No Zombie Probe Two' where place_id = '00000000-0000-4000-8000-000000024524';

-- The voucher gives 20000 + a 2000 bonus: 22000 spendable at the first place.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
values ('00000000-0000-4000-8000-0000000d4524', '00000000-0000-4000-8000-0000000a4524',
        '00000000-0000-4000-8000-000000014524', 20000, 'mxn', 'open', 'acct_test_4524',
        'voucher_200', 2000, 1000, 'cs_test_4524');
do $$ begin
  perform wallet_credit_purchase('00000000-0000-4000-8000-0000000d4524', 'pi_test_4524', now() - interval '1 minute', now() - interval '1 minute');
end $$;

-- ── Where a bill's payment lives (the only lines that know) ──
-- The guest's QR code.
create function pg_temp.code(p_consumer uuid, p_hash text) returns jsonb language sql as $$
  select public.pay_guest_code_set(p_consumer, p_hash); $$;
-- How the bill stands: open · sent · declined · accepted · paid · cancelled · expired.
create function pg_temp.state(p_bill uuid) returns text language sql as $$
  select case
    when b.status <> 'accepted' then b.status
    when a.status = 'closed' then 'paid'
    when a.status = 'released' then case when a.end_reason = 'expired' then 'expired' else 'cancelled' end
    else 'accepted' end
  from public.pay_bills b left join public.guest_pay_attempts a on a.id = b.attempt_id where b.id = p_bill; $$;
-- Why an accepted bill ended unpaid.
create function pg_temp.end_reason(p_bill uuid) returns text language sql as $$
  select a.end_reason from public.pay_bills b join public.guest_pay_attempts a on a.id = b.attempt_id where b.id = p_bill; $$;
-- pay_bill_end, the one door that ends a ticket: it finishes an accepted one too.
create function pg_temp.end_bill(p_bill uuid, p_by text, p_place uuid, p_consumer uuid, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare r jsonb; v_reason text := case p_by when 'waiter' then 'rejected' when 'timer' then 'expired' else 'cancelled' end;
begin
  r := public.pay_bill_end(p_bill, p_by, p_place, p_consumer, p_now);
  if r->>'outcome' = 'release' then
    perform public.pay_guest_claim_end((r->>'attempt_id')::uuid, v_reason, null, null, p_now);
    perform public.pay_guest_finish_release((r->>'attempt_id')::uuid, v_reason, p_now);
    r := public.pay_bill_end(p_bill, p_by, p_place, p_consumer, p_now);
  end if;
  return r;
end $$;
-- The owner's "cash received" in Business › Payments.
create function pg_temp.cash_received(p_bill uuid, p_place uuid, p_amount integer) returns jsonb language sql as $$
  select public.pay_guest_receive(b.attempt_id, p_place, p_amount) from public.pay_bills b where b.id = p_bill; $$;
-- The guest's paid bills (their Visits).
create function pg_temp.paid_count() returns integer language sql as $$
  select count(*)::integer from public.pay_tabs where consumer_id = '00000000-0000-4000-8000-0000000a4524' and status = 'paid'; $$;

-- ── The bill itself, through the functions every caller uses ──
create function pg_temp.spendable() returns integer language sql as $$
  select spendable_cents from wallet_balance('00000000-0000-4000-8000-0000000a4524', '00000000-0000-4000-8000-000000014524', 'mxn', false) $$;
-- A sent bill for Ada at a place (a fresh QR each time).
create function pg_temp.sent(p_n integer, p_bill integer, p_tip integer,
    p_place uuid default '00000000-0000-4000-8000-000000014524') returns uuid language plpgsql as $$
declare h text := repeat(md5('qr4524' || p_n), 2); o jsonb;
begin
  perform pg_temp.code('00000000-0000-4000-8000-0000000a4524', h);
  o := public.pay_bill_open(h, null, p_place, 'mxn', false, repeat('d', 64));
  perform public.pay_bill_send((o->>'bill_id')::uuid, p_place, 0, p_bill, p_tip, repeat('d', 64), 15, now());
  return (o->>'bill_id')::uuid;
end $$;
create function pg_temp.accept(p_bill uuid) returns jsonb language sql as $$
  select public.pay_bill_accept(p_bill, '00000000-0000-4000-8000-0000000a4524', 1, repeat(md5('tok' || p_bill::text), 2)); $$;
create function pg_temp.receive(p_bill uuid, p_place uuid default '00000000-0000-4000-8000-000000014524') returns jsonb language sql as $$
  select public.pay_bill_receive(p_bill, p_place, 1, repeat('e', 64)); $$;
create temp table s (k text primary key, id uuid);
grant all on s to public;

-- 1. Credits-only: accepted and live, not paid; the credit is held, not spent.
insert into s select 'a', pg_temp.sent(1, 5000, 0);
select is((select pg_temp.accept(id)->>'outcome' from s where k = 'a'), 'accepted', 'credits-only: the guest accepts');
select is((select pg_temp.state(id) from s where k = 'a'), 'accepted', 'live, waiting for the waiter');
select is(pg_temp.spendable(), 17000, 'its credit is held while live');
select is(pg_temp.paid_count(), 0, 'no visit while live');

-- 2. One open ticket per guest, at any place.
select pg_temp.code('00000000-0000-4000-8000-0000000a4524', repeat(md5('qr4524b'), 2));
insert into s select 'b', (public.pay_bill_open(repeat(md5('qr4524b'), 2), null, '00000000-0000-4000-8000-000000024524', 'mxn', false, repeat('d', 64))->>'bill_id')::uuid;
select is((select public.pay_bill_send(id, '00000000-0000-4000-8000-000000024524', 0, 1000, 0, repeat('d', 64))->>'code' from s where k = 'b'),
  'guest_busy', 'a second ticket cannot be sent while one is live');

-- 3. The guest's ✕ wins before the waiter; Receive then loses.
select is((select pg_temp.end_bill(id, 'guest', null, '00000000-0000-4000-8000-0000000a4524')->>'outcome' from s where k = 'a'),
  'ended', 'the guest ends the live ticket');
select is((select pg_temp.receive(id)->>'code' from s where k = 'a'), 'ended', 'Receive after the guest''s ✕ is refused');
select is((select pg_temp.state(id) || ':' || pg_temp.end_reason(id) from s where k = 'a'), 'cancelled:cancelled', 'an ended ticket says why');
select is(pg_temp.spendable(), 22000, 'ending frees the held credit, spending nothing');
select is((select public.pay_bill_end(id, 'waiter', '00000000-0000-4000-8000-000000024524', null)->>'outcome' from s where k = 'b'),
  'ended', 'the waiter at the other place ends theirs');

-- 4. Credits-only received: the credit is spent once, one visit.
insert into s select 'c', pg_temp.sent(3, 4000, 0);
select is((select pg_temp.accept(id)->>'outcome' from s where k = 'c'), 'accepted', 'the guest accepts');
select is((select pg_temp.receive(id, '00000000-0000-4000-8000-000000024524')->>'code' from s where k = 'c'), 'forbidden', 'another place cannot receive it');
select is((select pg_temp.receive(id)->>'outcome' from s where k = 'c'), 'paid', 'the waiter''s Receive pays it');
select is((select pg_temp.receive(id)->>'outcome' from s where k = 'c'), 'paid', 'a second Receive is the first');
select is((select pg_temp.end_bill(id, 'guest', null, '00000000-0000-4000-8000-0000000a4524')->>'code' from s where k = 'c'), 'paid', 'a paid ticket never ends');
select is(pg_temp.spendable(), 18000, 'the credit was spent exactly once');
select is(pg_temp.paid_count(), 1, 'one visit');

-- 5. A ticket past its clock ends by the timer and frees its credit.
insert into s select 'd', pg_temp.sent(4, 30000, 0);
select is((select pg_temp.accept(id)->>'outcome' from s where k = 'd'), 'accepted', 'MX$180 credit, MX$120 cash');
select is((select pg_temp.end_bill(id, 'timer', '00000000-0000-4000-8000-000000014524', null)->>'code' from s where k = 'd'), 'live', 'the timer waits for the clock');
select is((select pg_temp.end_bill(id, 'timer', '00000000-0000-4000-8000-000000014524', null, now() + interval '11 minutes')->>'outcome' from s where k = 'd'),
  'ended', 'past the clock it ends');
select is((select pg_temp.state(id) || ':' || pg_temp.end_reason(id) from s where k = 'd'), 'expired:expired', 'as expired');
select is(pg_temp.spendable(), 18000, 'its held credit is free again');

-- 6. Cash received by the owner pays it once, for the exact amount.
insert into s select 'e', pg_temp.sent(5, 30000, 1000);
select is((select pg_temp.accept(id)->>'outcome' from s where k = 'e'), 'accepted', 'MX$180 credit, MX$120 + MX$10 tip cash');
select is((select pg_temp.cash_received(id, '00000000-0000-4000-8000-000000014524', 12000)->>'code' from s where k = 'e'), 'amount_changed', 'a wrong amount writes nothing');
select is((select pg_temp.cash_received(id, '00000000-0000-4000-8000-000000014524', 13000)->>'outcome' from s where k = 'e'), 'received', 'Received pays a cash ticket');
select is(pg_temp.spendable(), 0, 'and spends its credit');

-- 7. Nothing ends without a reason.
select is((select count(*)::integer from s where pg_temp.state(id) in ('cancelled', 'expired') and k in ('a', 'd')
            and pg_temp.end_reason(id) is null), 0, 'every ended ticket has a reason');

select * from finish();
rollback;
