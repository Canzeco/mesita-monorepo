-- MESITA-4889, MESITA-7096 — how a bill closes: the guest's Pay first, then the
-- waiter's "I received". A Receive before the guest paid does nothing; credit
-- that covers the whole bill is paid by the guest's tap alone; "Not yet" frees
-- the hold and sends the bill back; the credits switch off spends none
-- (Cashback is off in the MVP, MESITA-5145: no bill earns any).
begin;
create extension if not exists pgtap with schema public;
select plan(76);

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
insert into public.place_cashback_settings (place_id) values
  ('00000000-0000-4000-8000-000000014889'),
  ('00000000-0000-4000-8000-000000024889');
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
  select public.pay_code_set(p_consumer, p_hash); $$;
-- What a bill came to: state|credit|cash bill|cash tip|the guest's spend|its cashback.
create function pg_temp.came(p_bill uuid) returns text language sql as $$
  select concat_ws('|', b.status, b.credit_cents, b.cash_cents - b.tip_cents, b.tip_cents,
    (select coalesce(sum(amount_cents), 0) from public.wallet_entries e where e.consumer_id = b.consumer_id and e.kind = 'spend'),
    (select coalesce(sum(amount_cents), 0) from public.wallet_entries e where e.bill_id = b.id and e.kind = 'cashback'))
  from public.pay_bills b where b.id = p_bill; $$;
-- The guest's paid bills (their Visits).
create function pg_temp.paid_count(p_consumer uuid) returns integer language sql as $$
  select count(*)::integer from public.pay_bills where consumer_id = p_consumer and status = 'paid'; $$;
-- The guest's ✕ on an accepted bill, finished.
create function pg_temp.guest_ends(b public.pay_bills) returns jsonb language plpgsql as $$
begin
  return public.pay_bill_end(b.id, 'guest', null, b.consumer_id);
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

-- ── Every place × credit × tip, with and without an early Receive: 18 × 2 ──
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
insert into public.place_cashback_settings (place_id)
values ('00000000-0000-4000-8000-000000034889');
do $$
declare r record; b public.pay_bills;
begin
  for r in select * from m order by n loop
    b := pg_temp.sent(r.n, r.place, r.credit, r.bill, r.tip);
    if r.first = 'waiter' and pg_temp.take(b)->>'code' is distinct from 'not_accepted' then
      raise exception 'an early Receive moved bill %', r.n;
    end if;
    perform pg_temp.pay(b);
    update m set alone = case when pg_temp.paid_count(b.consumer_id) > 0 then 'paid' else 'waits' end where n = r.n;
    perform pg_temp.take(b);
    update m set got = pg_temp.came(b.id) where n = r.n;
  end loop;
end $$;
select is(m.alone || ' ' || m.got, case when m.credit and m.bill <= 22000 and m.tip = 0 then 'paid ' else 'waits ' end || m.want,
  format('%s bill %s credit %s tip %s, %s first', m.place, m.bill, m.credit, m.tip, m.first)) from m order by n;

-- ── The edges ──
create temp table s (k text primary key, b public.pay_bills);
create function pg_temp.not_yet(b public.pay_bills, p_version integer default 1) returns jsonb language sql as $$
  select public.pay_bill_not_received(b.id, b.place_id, p_version); $$;
-- status|version|tender|marked not received?|the guest's held credit
create function pg_temp.now_is(b public.pay_bills) returns text language sql as $$
  select concat_ws('|', x.status, x.version, coalesce(x.tender, '-'), x.not_received_at is not null,
    (select held_cents from public.wallet_balance(x.consumer_id, x.place_id, 'mxn', false)))
  from public.pay_bills x where x.id = b.id; $$;
insert into s select 'edit', pg_temp.sent(101, '00000000-0000-4000-8000-000000014889', true, 50000, 1000);
select is((select pg_temp.take(b)->>'code' from s where k = 'edit'), 'not_accepted', 'the waiter cannot receive before the guest paid');
select is((select public.pay_bill_receive((b).id, '00000000-0000-4000-8000-000000024889', 1, repeat('e', 64))->>'code' from s where k = 'edit'), 'forbidden', 'never another place');
select is((select public.pay_bill_send((b).id, (b).place_id, 1, 60000, 1000, repeat('d', 64))->>'version' from s where k = 'edit'), '2', 'the bill is edited');
select is((select pg_temp.pay(b)->>'code' from s where k = 'edit'), 'quote_changed', 'the old numbers are not paid');
select is((select pg_temp.pay(b, 2)->>'status' from s where k = 'edit'), 'due', 'the new ones wait for the waiter');
select is((select pg_temp.take(b)->>'code' from s where k = 'edit'), 'stale', 'the old numbers are not received');
select is((select pg_temp.take(b, 2)->>'outcome' from s where k = 'edit'), 'paid', 'the waiter receives them');
select is((select pg_temp.take(b, 2)->>'outcome' from s where k = 'edit'), 'paid', 'a third tap moves nothing');
select is((select pg_temp.not_yet(b, 2)->>'code' from s where k = 'edit'), 'paid', 'a paid bill is never sent back');
select is((select pg_temp.paid_count((b).consumer_id) from s where k = 'edit'), 1, 'one paid bill');

insert into s select 'ends', pg_temp.sent(102, '00000000-0000-4000-8000-000000024889', false, 50000, 0);
select is((select pg_temp.pay(b)->>'status' from s where k = 'ends'), 'due', 'Pay alone does not close it');
select is((select pg_temp.guest_ends(b)->>'outcome' from s where k = 'ends'), 'ended', 'the guest cancels');
select is((select pg_temp.take(b)->>'code' from s where k = 'ends'), 'ended', 'a cancelled bill is not received');
select is((select pg_temp.not_yet(b)->>'code' from s where k = 'ends'), 'ended', 'nor sent back');

-- "Not yet" (MESITA-7096).
insert into s select 'ny', pg_temp.sent(103, '00000000-0000-4000-8000-000000014889', true, 50000, 1000);
select is((select pg_temp.not_yet(b)->>'code' from s where k = 'ny'), 'not_accepted', 'nothing to refuse before I paid');
select is((select pg_temp.pay(b)->>'status' from s where k = 'ny'), 'due', 'the guest says I paid');
select is((select pg_temp.now_is(b) from s where k = 'ny'), 'accepted|1|cash|f|22000', 'the credit is held');
select is((select public.pay_bill_not_received((b).id, '00000000-0000-4000-8000-000000024889', 1)->>'code' from s where k = 'ny'), 'forbidden', 'never from another place');
select is((select pg_temp.not_yet(b)->>'outcome' from s where k = 'ny'), 'not_received', 'the waiter says Not yet');
select is((select pg_temp.now_is(b) from s where k = 'ny'), 'sent|2|-|t|0', 'it is the guest''s again and the credit is free');
select is((select pg_temp.not_yet(b)->>'outcome' from s where k = 'ny'), 'already', 'twice is once');
update public.wallet_payments set created_at = created_at - interval '1 minute' where bill_id = (select (b).id from s where k = 'ny');
select is((select pg_temp.pay(b, 2)->>'status' from s where k = 'ny'), 'due', 'I paid, again');
select is((select pg_temp.now_is(b) from s where k = 'ny'), 'accepted|2|cash|f|22000', 'held once more, the mark gone');
select is((select pg_temp.take(b, 2)->>'outcome' from s where k = 'ny'), 'paid', 'and received');
select is((select pg_temp.came((b).id) from s where k = 'ny'), 'paid|22000|28000|1000|-22000|0', 'the credit is spent once');

-- "Use my credits" off (MESITA-7096).
insert into s select 'off', pg_temp.sent(104, '00000000-0000-4000-8000-000000014889', true, 10000, 0);
select is((select public.pay_bill_accept((b).id, (b).consumer_id, 1, repeat(md5('off'), 2), p_use_credits => false)->>'status' from s where k = 'off'), 'due', 'credit that covers it all, switched off: the table takes it');
select is((select pg_temp.now_is(b) from s where k = 'off'), 'accepted|1|cash|f|0', 'no credit is held');
select is((select quote->>'outside_cents' from public.pay_bills where id = (select (b).id from s where k = 'off')), '10000', 'the waiter reads the whole amount');
select is((select pg_temp.not_yet(b)->>'outcome' from s where k = 'off'), 'not_received', 'Not yet');
select is((select quote->>'credit_cents' from public.pay_bills where id = (select (b).id from s where k = 'off')), '10000', 'the bill is priced again with the credit');
update public.wallet_payments set created_at = created_at - interval '1 minute' where bill_id = (select (b).id from s where k = 'off');
select is((select pg_temp.pay(b, 2)->>'status' from s where k = 'off'), 'closed', 'switched back on, one tap pays it');
select is((select pg_temp.came((b).id) from s where k = 'off'), 'paid|10000|0|0|-10000|0', 'with credit alone');

select is((select count(*)::int
             from unnest(array['anon', 'authenticated']) r,
                  unnest(array['public.pay_bill_receive(uuid, uuid, integer, text, timestamptz)',
                               'public.pay_bill_not_received(uuid, uuid, integer, timestamptz)',
                               'public.pay_bill_accept(uuid, uuid, integer, text, integer, timestamptz, boolean)',
                               'public.pay_bill_accept_card(uuid, uuid, integer, text, text, timestamptz, boolean)']) f
            where has_function_privilege(r, f, 'execute')), 0, 'clients never call them');
insert into s select 'late', pg_temp.sent(106, '00000000-0000-4000-8000-000000024889', false, 50000, 0);
select is((select public.pay_bill_receive((b).id, (b).place_id, 1, repeat('e', 64), now() + interval '11 minutes')->>'code' from s where k = 'late'), 'ended', 'a bill past its ten minutes is not received (MESITA-5236)');

-- A guest for the suspension checks below.
insert into auth.users (id) values ('00000000-0000-4000-8000-0000900d4889');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000900d4889') on conflict do nothing;

-- ── Five closed tickets at one restaurant suspend the guest (MESITA-4899) ──
select is((select count(*)::int from generate_series(1, 4) g where public.consumer_bill_closed('00000000-0000-4000-8000-0000900d4889', '00000000-0000-4000-8000-000000014889')), 0, 'four do not');
select is(public.consumer_bill_closed('00000000-0000-4000-8000-0000900d4889', '00000000-0000-4000-8000-000000024889'), false, 'nor one at another place');
select is(public.consumer_bill_closed('00000000-0000-4000-8000-0000900d4889', '00000000-0000-4000-8000-000000014889'), true, 'the fifth at one place does');
select is((select closures from public.consumer_suspensions where consumer_id = '00000000-0000-4000-8000-0000900d4889' and reinstated_at is null), 5, 'and it is on record');
update public.consumer_suspensions set reinstated_at = now() + interval '1 second' where consumer_id = '00000000-0000-4000-8000-0000900d4889';
select is(public.consumer_bill_closed('00000000-0000-4000-8000-0000900d4889', '00000000-0000-4000-8000-000000014889', now() + interval '2 seconds'), false, 'reinstated, the count starts over');
select is((select count(*)::int
             from unnest(array['anon', 'authenticated']) r
            where has_function_privilege(r, 'public.consumer_bill_closed(uuid, uuid, timestamptz)', 'execute')
               or exists (select 1 from unnest(array['select', 'insert', 'update', 'delete']) t
                           where has_table_privilege(r, 'public.consumer_suspensions', t))), 0, 'clients never touch it');

select * from finish();
rollback;
