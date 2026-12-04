-- MESITA-4889 — the pay handshake: the guest's Pay and the waiter's Receive, in
-- any order, close the same bill the same way, with or without credit and tip
-- (Cashback is off in the MVP, MESITA-5145: no bill earns any); alone neither does; a changed bill clears the waiter's tap.
begin;
create extension if not exists pgtap with schema public;
select plan(70);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000f4889');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000014889', 'mesita-4889-d', 'active', 'generating', 'MXN', 'Hand Plain'),
  ('00000000-0000-4000-8000-000000024889', 'mesita-4889-c', 'active', 'generating', 'MXN', 'Hand Cashback'),
  ('00000000-0000-4000-8000-000000034889', 'mesita-4889-n', 'active', 'generating', 'MXN', 'Hand Nothing');
update public.place_google set google_name = 'Hand Plain' where place_id = '00000000-0000-4000-8000-000000014889';
update public.place_google set google_name = 'Hand Cashback' where place_id = '00000000-0000-4000-8000-000000024889';
update public.place_google set google_name = 'Hand Nothing' where place_id = '00000000-0000-4000-8000-000000034889';
-- The first place has rates but no Credits Agreement, so it earns nothing; the
-- second earns cashback (Discount is gone, MESITA-5076). MESITA-5134: the
-- rate is the package's 5% (cashback_defaults); the place rows are parked.
insert into public.place_cashback_settings (place_id, welcome_bps, returning_bps, small_bonus_bps) values
  ('00000000-0000-4000-8000-000000014889', 0, 1000, 2000),
  ('00000000-0000-4000-8000-000000024889', 0, 1000, 2000);
insert into public.loyalty_cards_contracts (place_id, signed_by, signer_role, terms_version, text_sha256)
values ('00000000-0000-4000-8000-000000024889', '00000000-0000-4000-8000-0000000f4889', 'owner', 'draft-2026-11', repeat('0', 64));
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
values ('00000000-0000-4000-8000-000000024889', 'acct_test_24889', false, true);
-- MESITA-5145: Cashback is off in the MVP (the guard refuses loyalty_cards),
-- so the second place, signed and charging, earns nothing either.

-- ── Where a bill's payment lives (MESITA-5505: the only lines that know;
-- MESITA-5452 merges guest_pay_attempts and pay_tabs into pay_bills) ──
-- The guest's QR code.
create function pg_temp.code(p_consumer uuid, p_hash text) returns jsonb language sql as $$
  select public.pay_guest_code_set(p_consumer, p_hash); $$;
-- What a bill came to: state|credit|cash bill|cash tip|the guest's spend|its cashback.
create function pg_temp.came(p_bill uuid) returns text language sql as $$
  select concat_ws('|', case when a.status = 'closed' then 'paid' else a.status end, t.credit_cents, t.cash_bill_cents, t.cash_tip_cents,
    (select coalesce(sum(amount_cents), 0) from public.wallet_entries e where e.consumer_id = a.consumer_id and e.kind = 'spend'),
    (select coalesce(sum(amount_cents), 0) from public.wallet_entries e where e.tab_id = t.id and e.kind = 'cashback'))
  from public.pay_bills b join public.guest_pay_attempts a on a.id = b.attempt_id
  left join public.pay_tabs t on t.id = a.tab_id where b.id = p_bill; $$;
-- The guest's paid bills (their Visits).
create function pg_temp.paid_count(p_consumer uuid) returns integer language sql as $$
  select count(*)::integer from public.pay_tabs where consumer_id = p_consumer and status = 'paid'; $$;
-- The guest's ✕ on an accepted bill, finished.
create function pg_temp.guest_ends(b public.pay_bills) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  r := public.pay_bill_end(b.id, 'guest', null, b.consumer_id);
  if r->>'outcome' = 'release' then
    perform public.pay_guest_claim_end((r->>'attempt_id')::uuid, 'cancelled');
    perform public.pay_guest_finish_release((r->>'attempt_id')::uuid, 'cancelled');
    r := public.pay_bill_end(b.id, 'guest', null, b.consumer_id);
  end if;
  return r;
end $$;

-- A new guest with MX$220 of credit (or none) and a sent bill.
create function pg_temp.sent(p_n integer, p_place uuid, p_credit boolean, p_bill integer, p_tip integer)
returns public.pay_bills language plpgsql as $$
declare
  g uuid := ('00000000-0000-4000-8000-0000' || lpad(p_n::text, 4, '0') || '4889')::uuid;
  h text := repeat(md5('qr' || p_n), 2);
  o jsonb;
  b public.pay_bills;
begin
  insert into auth.users (id) values (g);
  insert into public.consumers (id, first_name) values (g, 'Guest') on conflict do nothing;
  if p_credit then
    insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                         voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
    values (g, g, p_place, 20000, 'mxn', 'open', 'acct_test_4889', 'voucher_200', 2000, 1000, 'cs_test_4889_' || p_n);
    perform public.wallet_credit_purchase(g, 'pi_test_4889_' || p_n, now() - interval '1 minute', now() - interval '1 minute');
  end if;
  perform pg_temp.code(g, h);
  o := public.pay_bill_open(h, null, p_place, 'mxn', false, repeat('d', 64));
  perform public.pay_bill_send((o->>'bill_id')::uuid, p_place, 0, p_bill, p_tip, repeat('d', 64), 15, now());
  select * into b from public.pay_bills where id = (o->>'bill_id')::uuid;
  return b;
end $$;
create function pg_temp.pay(b public.pay_bills, p_version integer default 1) returns jsonb language sql as $$
  select public.pay_bill_accept(b.id, b.consumer_id, p_version, repeat(md5('tok' || b.id::text), 2)); $$;
create function pg_temp.take(b public.pay_bills, p_version integer default 1) returns jsonb language sql as $$
  select public.pay_bill_receive(b.id, b.place_id, p_version, repeat('e', 64)); $$;

-- ── Every place × credit × tip, both orders: 18 × 2 ──
create temp table m (n integer, place uuid, credit boolean, bill integer, tip integer, first text, got text, alone text, want text);
insert into m (n, place, credit, bill, tip, first, want)
select (row_number() over ())::integer, p.id, c.credit, c.bill, t.tip, f.first,
       concat_ws('|', 'paid', d.cred, c.bill - d.cred, t.tip, -d.cred,
         0)
  from (values (1, '00000000-0000-4000-8000-000000014889'::uuid), (2, '00000000-0000-4000-8000-000000024889'::uuid), (3, '00000000-0000-4000-8000-000000034889'::uuid)) p(k, id)
  cross join (values (false, 50000), (true, 50000), (true, 10000)) c(credit, bill)
  cross join (values (0), (1000)) t(tip)
  cross join (values ('guest'), ('waiter')) f(first)
  cross join lateral (select case when c.credit then least(22000, c.bill) else 0 end as cred) d;
-- The third place gives nothing: Cashback is off there (no switch row); its
-- parked rates are not read.
insert into public.place_cashback_settings (place_id, welcome_bps, returning_bps)
values ('00000000-0000-4000-8000-000000034889', 0, 0);
do $$
declare r record; b public.pay_bills;
begin
  for r in select * from m order by n loop
    b := pg_temp.sent(r.n, r.place, r.credit, r.bill, r.tip);
    if r.first = 'guest' then perform pg_temp.pay(b); else perform pg_temp.take(b); end if;
    update m set alone = case when pg_temp.paid_count(b.consumer_id) > 0 then 'paid' else 'waits' end where n = r.n;
    if r.first = 'guest' then perform pg_temp.take(b); else perform pg_temp.pay(b); end if;
    update m set got = pg_temp.came(b.id) where n = r.n;
  end loop;
end $$;
select is(m.alone || ' ' || m.got, 'waits ' || m.want,
  format('%s bill %s credit %s tip %s, %s first', m.place, m.bill, m.credit, m.tip, m.first)) from m order by n;

-- ── The edges ──
create temp table s (k text primary key, b public.pay_bills);
insert into s select 'edit', pg_temp.sent(101, '00000000-0000-4000-8000-000000014889', true, 50000, 1000);
select is((select pg_temp.take(b)->>'outcome' from s where k = 'edit'), 'ready', 'the waiter taps first');
select is((select pg_temp.take(b)->>'outcome' from s where k = 'edit'), 'ready', 'twice is once');
select is((select public.pay_bill_receive((b).id, '00000000-0000-4000-8000-000000024889', 1, repeat('e', 64))->>'code' from s where k = 'edit'), 'forbidden', 'never another place');
select is((select took_cents from public.pay_bills where id = (select (b).id from s where k = 'edit')), 29000, 'what they took is kept');
select is((select public.pay_bill_send((b).id, (b).place_id, 1, 60000, 1000, repeat('d', 64))->>'version' from s where k = 'edit'), '2', 'the bill is edited');
select is((select received_version from public.pay_bills where id = (select (b).id from s where k = 'edit')), null, 'an edit clears the tap');
select is((select pg_temp.take(b)->>'code' from s where k = 'edit'), 'stale', 'the old numbers are not received');
select is((select pg_temp.pay(b)->>'code' from s where k = 'edit'), 'quote_changed', 'nor paid');
select is((select pg_temp.pay(b, 2)->>'status' from s where k = 'edit'), 'due', 'the new ones wait for the waiter');
select is((select public.pay_bill_unreceive((b).id, (b).place_id)->>'code' from s where k = 'edit'), 'accepted', 'nothing is undone after Pay');
select is((select pg_temp.take(b, 2)->>'outcome' from s where k = 'edit'), 'paid', 'and then both coincide');
select is((select pg_temp.take(b, 2)->>'outcome' from s where k = 'edit'), 'paid', 'a third tap moves nothing');
select is((select pg_temp.paid_count((b).consumer_id) from s where k = 'edit'), 1, 'one paid bill');

insert into s select 'undo', pg_temp.sent(102, '00000000-0000-4000-8000-000000024889', false, 50000, 0);
select is((select pg_temp.take(b)->>'outcome' from s where k = 'undo'), 'ready', 'tapped');
select is((select public.pay_bill_unreceive((b).id, (b).place_id)->>'outcome' from s where k = 'undo'), 'undone', 'and taken back');
select is((select took_cents from public.pay_bills where id = (select (b).id from s where k = 'undo')), null, 'nothing was taken');
select is((select pg_temp.pay(b)->>'status' from s where k = 'undo'), 'due', 'Pay alone does not close it');
select is((select pg_temp.guest_ends(b)->>'outcome' from s where k = 'undo'), 'ended', 'the guest cancels');
select is((select pg_temp.take(b)->>'code' from s where k = 'undo'), 'ended', 'a cancelled bill is not received');

insert into s select 'drift', pg_temp.sent(103, '00000000-0000-4000-8000-000000024889', false, 50000, 0);
select is((select pg_temp.take(b)->>'outcome' from s where k = 'drift'), 'ready', 'tapped with no credit');
-- MESITA-5145: a Prepay bought at the table settles; what was paid is
-- spendable at once, so the open bill re-quotes with it.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id,
                                     voucher, bonus_cents, application_fee_cents, origin)
values ('00000000-0000-4000-8000-0000a1034889', '00000000-0000-4000-8000-000001034889', '00000000-0000-4000-8000-000000024889',
        100000, 'mxn', 'open', 'acct_test_24889', 'voucher_1000', 15000, 5000, 'pay_bill');
do $$ begin perform public.wallet_credit_purchase('00000000-0000-4000-8000-0000a1034889', 'pi_test_4889_drift', null); end $$;
select is((select pg_temp.pay(b)->>'code' from s where k = 'drift'), 'quote_changed', 'a Prepay that landed changes the quote: the old version is refused');
select is((select concat_ws('|', version, coalesce(received_version::text, 'none'), took_cents) from public.pay_bills where id = (select (b).id from s where k = 'drift')), '2|none|50000', 'both tap again; what was taken is remembered');

insert into s select 'gone', pg_temp.sent(104, '00000000-0000-4000-8000-000000024889', false, 50000, 0);
select is((select pg_temp.take(b)->>'outcome' from s where k = 'gone'), 'ready', 'tapped');
select is((select public.pay_bill_decline((b).id, (b).consumer_id, 1)->>'outcome' from s where k = 'gone'), 'declined', 'the guest declines');
select is((select concat_ws('|', coalesce(received_version::text, 'none'), took_cents) from public.pay_bills where id = (select (b).id from s where k = 'gone')), 'none|50000', 'the tap is gone, the money is not forgotten');

insert into s select 'fired', pg_temp.sent(105, '00000000-0000-4000-8000-000000034889', false, 50000, 0);
select is((select pg_temp.take(b)->>'outcome' from s where k = 'fired'), 'ready', 'tapped');

select ok(not has_function_privilege('authenticated', 'public.pay_bill_receive(uuid, uuid, integer, text, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.pay_bill_unreceive(uuid, uuid, timestamptz)', 'execute'), 'clients never call them');
insert into s select 'late', pg_temp.sent(106, '00000000-0000-4000-8000-000000024889', false, 50000, 0);
select is((select public.pay_bill_receive((b).id, (b).place_id, 1, repeat('e', 64), now() + interval '11 minutes')->>'code' from s where k = 'late'), 'ended', 'a bill past its ten minutes is not received (MESITA-5236)');

-- A guest for the suspension checks below.
insert into auth.users (id) values ('00000000-0000-4000-8000-0000900d4889');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000900d4889') on conflict do nothing;

-- ── Five closed tickets at one restaurant suspend the guest (MESITA-4899) ──
select is((select count(*)::int from generate_series(1, 4) g where public.guest_ticket_closed('00000000-0000-4000-8000-0000900d4889', '00000000-0000-4000-8000-000000014889')), 0, 'four do not');
select is(public.guest_ticket_closed('00000000-0000-4000-8000-0000900d4889', '00000000-0000-4000-8000-000000024889'), false, 'nor one at another place');
select is(public.guest_ticket_closed('00000000-0000-4000-8000-0000900d4889', '00000000-0000-4000-8000-000000014889'), true, 'the fifth at one place does');
select is((select closures from public.guest_suspensions where consumer_id = '00000000-0000-4000-8000-0000900d4889' and reinstated_at is null), 5, 'and it is on record');
update public.guest_suspensions set reinstated_at = now() + interval '1 second' where consumer_id = '00000000-0000-4000-8000-0000900d4889';
select is(public.guest_ticket_closed('00000000-0000-4000-8000-0000900d4889', '00000000-0000-4000-8000-000000014889', now() + interval '2 seconds'), false, 'reinstated, the count starts over');
select ok(not has_table_privilege('authenticated', 'public.guest_suspensions', 'select') and not has_function_privilege('anon', 'public.guest_ticket_closed(uuid, uuid, timestamptz)', 'execute'), 'clients never touch it');

select * from finish();
rollback;
