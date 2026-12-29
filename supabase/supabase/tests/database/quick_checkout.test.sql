-- MESITA-8110 — Quick Checkout (money): a visitor with no account buys a
-- voucher and someone takes it later through its link.
--   · one structure: the purchase has no owner until it is taken, once;
--   · strangers never fill a place, nor one address what strangers may use;
--   · a purchase is credited once, only by its own settle, never without a link;
--   · nobody gets both the money back and the credit, before or after;
--   · an ended Merchant account pays it as a refund, with the debt unchanged;
--   · the bonus keeps its time, counted from the payment.
-- Two people at once: quick_checkout_concurrent.test.sql.
-- One transaction that rolls back.

begin;

create extension if not exists pgtap with schema public;

select plan(70);

create function pg_temp.id(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid; $$;
create function pg_temp.ana() returns uuid language sql immutable as $$ select pg_temp.id('a8110'); $$;
create function pg_temp.beto() returns uuid language sql immutable as $$ select pg_temp.id('b8110'); $$;
create function pg_temp.carla() returns uuid language sql immutable as $$ select pg_temp.id('f8110'); $$;
create function pg_temp.owner() returns uuid language sql immutable as $$ select pg_temp.id('c8110'); $$;
create function pg_temp.staff() returns uuid language sql immutable as $$ select pg_temp.id('d8110'); $$;
-- Place n: 1 sells and is refunded, 2 opens only, 3 is small, 4 ends its account, 5 sold half its limit.
create function pg_temp.place(p_n integer) returns uuid language sql immutable as $$ select pg_temp.id(p_n || '8110'); $$;
create function pg_temp.hash(p text) returns text language sql immutable as $$ select encode(sha256(p::bytea), 'hex'); $$;

insert into auth.users (id) select x from unnest(array[pg_temp.ana(), pg_temp.beto(), pg_temp.carla(), pg_temp.owner(), pg_temp.staff()]) x;
insert into public.consumers (id) select x from unnest(array[pg_temp.ana(), pg_temp.beto(), pg_temp.carla(), pg_temp.owner(), pg_temp.staff()]) x
  on conflict do nothing;
insert into public.places (id, slug, status, content_status, currency, name, business_status)
select pg_temp.place(g), 'mesita-8110-' || g, 'active', 'generating', 'MXN', 'Quick Probe ' || g, 'OPERATIONAL' from generate_series(1, 5) g;
insert into public.place_members (place_id, consumer_id, role, method) values (pg_temp.place(4), pg_temp.owner(), 'owner', 'review');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values
  (pg_temp.place(4), 'acct_test_8110', false, true);
insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                       fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                       terms_version, text_sha256, status, signed_at, decided_at)
select pg_temp.place(g), false, gen_random_uuid(), 100000, 'mxn', 18, current_date, 'ecb', case g when 3 then 100000 when 5 then 200000 else 1800000 end,
       200, 1000, 500, 'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
       'approved', now() - interval '2 days', now() - interval '2 days'
  from generate_series(1, 5) g;

-- Purchase n: its own request, browser, address and key unless a case says so.
create function pg_temp.open(p_n integer, p_place integer default 1, p_address text default null, p_browser text default null,
                             p_big boolean default false, p_limit bigint default null) returns jsonb language sql as $$
  select public.wallet_quick_open(jsonb_build_object(
      'place_id', pg_temp.place(p_place), 'amount_cents', case when p_big then 50000 else 20000 end,
      'bonus_cents', case when p_big then 5000 else 1000 end, 'currency', 'mxn', 'livemode', false,
      'request_id', pg_temp.id('e' || p_n), 'stripe_account_id', 'acct_test_8110',
      'voucher', case when p_big then 'voucher_1000' else 'voucher_200' end, 'application_fee_cents', 0, 'pay_window_minutes', 35),
    p_limit, 'google', pg_temp.hash('key' || p_n), 'sealed' || p_n, pg_temp.hash(coalesce(p_browser, 'browser' || p_n)),
    pg_temp.hash(coalesce(p_address, 'address' || p_n)), 'es', 10, 3); $$;
create function pg_temp.answer(r jsonb) returns text language sql as $$ select coalesce(r ->> 'code', r ->> 'outcome', r ->> 'ok'); $$;
create function pg_temp.buy(p_n integer) returns uuid language sql as $$
  select id from public.wallet_purchases where request_id = pg_temp.id('e' || p_n) and paid_by = 'quick_checkout'; $$;
-- Stripe says it was paid p_ago; the bonus lands three hours after that.
create function pg_temp.settle(p_n integer, p_ago interval default interval '1 minute', p_gone integer default 0, p_reason text default 'refund',
                               p_dispute text default null, p_email text default 'payer@example.com', p_session text default null)
 returns jsonb language sql as $$
  select public.wallet_quick_settle(pg_temp.buy(p_n), coalesce(p_session, 'cs_8110_' || p_n), 'pi_8110_' || p_n, now() - p_ago,
    now() - p_ago + interval '3 hours', p_gone, p_reason, p_dispute, case when p_dispute is not null then now() end, p_email); $$;
create function pg_temp.sold(p_n integer, p_place integer default 1, p_ago interval default interval '1 minute') returns void language plpgsql as $$
begin
  if pg_temp.answer(pg_temp.open(p_n, p_place)) <> 'true' or pg_temp.answer(pg_temp.settle(p_n, p_ago)) <> 'credited' then
    raise exception 'fixture % not sold', p_n;
  end if;
end $$;
create function pg_temp.claim(p_n integer, p_guest uuid, p_key text default null) returns text language sql as $$
  select coalesce(r ->> 'code', concat_ws('|', r ->> 'outcome', r ->> 'kind', r ->> 'price_left_cents', r ->> 'bonus_left_cents'))
    from public.wallet_voucher_claim(pg_temp.hash(coalesce(p_key, 'key' || p_n)), p_guest, false) r; $$;
create function pg_temp.state(p_n integer) returns text language sql as $$
  select concat_ws('|', s ->> 'state', s ->> 'price_left_cents', s ->> 'bonus_left_cents') from public.voucher_link_state(pg_temp.buy(p_n)) s; $$;
-- The purchase's ledger: entries, their sum, and how many have an owner.
create function pg_temp.ledger(p_n integer) returns text language sql as $$
  select concat_ws('|', count(*), coalesce(sum(amount_cents), 0), count(consumer_id)) from public.wallet_entries where purchase_id = pg_temp.buy(p_n); $$;
create function pg_temp.holds(p_guest uuid) returns text language sql as $$
  select concat_ws('|', available_cents, pending_cents, held_cents, spendable_cents)
    from public.wallet_balance(p_guest, pg_temp.place(1), 'mxn', false); $$;
create function pg_temp.told(p_kind text, p_guest uuid) returns integer language sql as $$
  select count(*)::integer from public.consumer_notifications where kind = p_kind and consumer_id = p_guest; $$;

-- ━━━ Access ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select relrowsecurity from pg_class where oid = 'public.voucher_links'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'voucher_links')
    and not exists (select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
                     where has_table_privilege(r, 'public.voucher_links', p)),
  'no client role reads or writes a voucher link');
select is(
  (select count(*)::integer from pg_proc p, unnest(array['anon', 'authenticated']) r
    where p.pronamespace = 'public'::regnamespace
      and (p.proname like 'voucher\_link\_%' or p.proname like 'wallet\_quick\_%' or p.proname = 'wallet_voucher_claim')
      and (has_function_privilege(r, p.oid, 'EXECUTE') or not has_function_privilege('service_role', p.oid, 'EXECUTE') or not p.prosecdef)),
  0, 'and its seven functions are the service role''s only');

-- ━━━ Opening ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table first_open as select pg_temp.open(201, 2) as r;
select is(
  (select concat_ws('|', p.status, p.paid_by, p.source, p.channel, p.pay_source, p.consumer_id is null, p.claimed_at is null, l.email_status)
     from public.wallet_purchases p join public.voucher_links l on l.purchase_id = p.id
    where p.id = (select (r ->> 'purchase_id')::uuid from first_open)),
  'opening|quick_checkout|google|web|card|t|t|waiting', 'one purchase with no owner, and its link beside it');
select is(
  (select concat_ws('|', r ->> 'code', (r ->> 'purchase_id')::uuid = pg_temp.buy(201)) from pg_temp.open(201, 2) r),
  'duplicate|t', 'the same tap from the same browser finds its own purchase');
select is(pg_temp.open(201, 2, p_browser => 'other'), '{"ok": false, "code": "request_used"}'::jsonb, 'another browser learns nothing of it');
select is(concat_ws('|', pg_temp.answer(pg_temp.open(202, p_limit => 20000)), pg_temp.buy(202)), 'place_cap', 'over the place''s limit nothing is written');

select is(
  (select string_agg(pg_temp.answer(pg_temp.open(g, 2, p_address => 'one')), '|') from generate_series(211, 215) g),
  'true|true|true|address_busy|address_busy', 'one address keeps three unpaid at a place, whatever browser key it sends');
select is(pg_temp.answer(pg_temp.open(221, 2)), 'true', 'and another address still buys');
select is(
  (select string_agg(pg_temp.answer(pg_temp.open(g, 2)), '|') from generate_series(222, 227) g),
  'true|true|true|true|true|quick_busy', 'ten unpaid at a place, and no more');
update public.wallet_purchases set created_at = now() - interval '56 minutes' where place_id = pg_temp.place(2);
select is(pg_temp.answer(pg_temp.open(228, 2)), 'true', 'one left unpaid past its window stops counting');
select is(concat_ws('|', pg_temp.answer(pg_temp.open(301, 3, p_big => true)), pg_temp.answer(pg_temp.open(302, 3))), 'true|quick_busy',
  'a small place sells the first, and unpaid ones never pass a quarter of its limit');
-- Place 5: MX$1,050 of its MX$2,000 is sold. A quarter of the limit is MX$500,
-- a quarter of the room that is left is under MX$240.
select pg_temp.sold(g, 5) from generate_series(501, 505) g;
select is(concat_ws('|', pg_temp.answer(pg_temp.open(506, 5)), pg_temp.answer(pg_temp.open(507, 5))), 'true|quick_busy',
  'nor a quarter of the room a place that sold half still has');
select is(
  public.wallet_open_purchase(jsonb_build_object('consumer_id', pg_temp.ana(), 'place_id', pg_temp.place(5), 'amount_cents', 50000,
    'bonus_cents', 5000, 'currency', 'mxn', 'livemode', false, 'request_id', pg_temp.id('5d8110'), 'stripe_account_id', 'acct_test_8110',
    'voucher', 'voucher_1000', 'application_fee_cents', 0), '[]'::jsonb, null) ->> 'ok',
  'true', 'so a guest in the app still buys');

-- ━━━ What a Quick purchase can be ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok($$update public.wallet_purchases set voucher = 'voucher_5000' where id = pg_temp.buy(228)$$, '23514', null, 'never a Big');
select throws_ok($$update public.wallet_purchases set consumer_id = pg_temp.ana() where id = pg_temp.buy(228)$$, '23514', null, 'an owner only by taking it');
select throws_ok($$update public.wallet_purchases set claimed_at = now() where id = pg_temp.buy(228)$$, '23514', null, 'and only once it is paid');

-- ━━━ Settling ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.open(1);
select is(
  concat_ws('|', public.wallet_credit_purchase(pg_temp.buy(1), 'pi_8110_1') ->> 'code', pg_temp.ledger(1), pg_temp.claim(1, pg_temp.ana())),
  'quick_settle_only|0|0|0|not_paid', 'nothing credits it but its own settle, and unpaid it cannot be taken');
select is(concat_ws('|', pg_temp.answer(pg_temp.settle(1)), pg_temp.answer(pg_temp.settle(1)), pg_temp.ledger(1)), 'credited|already_paid|2|21000|0',
  'settled twice, credited once, to nobody yet');
select is(
  (select string_agg(kind || ' ' || (available_at - now()), '|' order by kind) from public.wallet_entries where purchase_id = pg_temp.buy(1)),
  'bonus 02:59:00|voucher -00:01:00', 'the bonus lands three hours after the payment');
select is(public.wallet_place_outstanding(pg_temp.place(1), 'mxn', false), 21000, 'the place owes it already');
select is(concat_ws('|', pg_temp.answer(pg_temp.settle(1, p_session => 'cs_other')), pg_temp.ledger(1)), 'session_mismatch|2|21000|0', 'another session settles nothing');

select pg_temp.open(2);
delete from public.voucher_links where purchase_id = pg_temp.buy(2);
select throws_like('select pg_temp.settle(2)', '%has no link%', 'without a link it is never credited');
select is((select status || pg_temp.ledger(2) from public.wallet_purchases where id = pg_temp.buy(2)), 'opening0|0|0', 'and stays unpaid');

select pg_temp.open(3);
update public.wallet_purchases set status = 'expired' where id = pg_temp.buy(3);
select is(concat_ws('|', pg_temp.state(3), pg_temp.answer(pg_temp.settle(3, p_email => 'not an address')), pg_temp.state(3)),
  'expired|20000|1000|credited|ready|20000|1000', 'paid after it expired, it is credited all the same');
select is((select concat_ws('|', email_status, payer_email) from public.voucher_links where purchase_id = pg_temp.buy(3)), 'waiting',
  'and an address that does not fit is left out, never an error');

select pg_temp.open(4);
select is(
  concat_ws('|', pg_temp.answer(pg_temp.settle(4, p_gone => 20000)), pg_temp.state(4), pg_temp.ledger(4), pg_temp.claim(4, pg_temp.ana())),
  'credited|refunded|0|0|4|0|0|refunded', 'a payment already given back leaves nothing to take');

insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents)
values (pg_temp.id('5c8110'), pg_temp.carla(), pg_temp.place(1), 20000, 'mxn', 'open', 'acct_test_8110', 'voucher_200', 1000);
select is(
  concat_ws('|', public.wallet_quick_settle(pg_temp.id('5c8110'), 'cs', 'pi', now(), now()) ->> 'code',
            public.wallet_credit_purchase(pg_temp.id('5c8110'), 'pi_8110_c') ->> 'outcome', public.voucher_link_state(pg_temp.id('5c8110'))),
  'not_found|credited', 'a customer''s purchase is settled as before, and has no link');

-- ━━━ Refunds before anyone takes it ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create function pg_temp.refunded(p_n integer, p_cents integer, p_reason text default 'refund') returns text language sql as $$
  select concat_ws('|', r ->> 'status', r ->> 'uncovered_cents') from public.wallet_refund_purchase(pg_temp.buy(p_n), p_cents, p_reason) r; $$;
select pg_temp.sold(10);
select is(concat_ws('|', pg_temp.refunded(10, 20000), pg_temp.ledger(10), pg_temp.claim(10, pg_temp.ana())), 'refunded|0|4|0|0|refunded',
  'a full refund cancels the credit, the pending bonus too');
select pg_temp.sold(11, 1, interval '5 hours');
select is(concat_ws('|', pg_temp.refunded(11, 20000), pg_temp.ledger(11)), 'refunded|0|4|0|0', 'the same once the bonus landed');
select pg_temp.sold(12);
select is(concat_ws('|', pg_temp.refunded(12, 10000), pg_temp.ledger(12), pg_temp.state(12)), 'partly_refunded|0|4|10500|0|ready|10000|500',
  'half back leaves half of each part');
select is(concat_ws('|', pg_temp.claim(12, pg_temp.carla()), pg_temp.told('credit_arrived', pg_temp.carla())), 'claimed|credit|10000|500|1',
  'and the half is taken (the one notice is of the voucher bought in the app)');

-- ━━━ Disputes before anyone takes it ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.open(13);
select pg_temp.settle(13, p_dispute => 'needs_response');
select is(concat_ws('|', pg_temp.state(13), pg_temp.claim(13, pg_temp.ana())), 'disputed|20000|1000|disputed', 'nobody takes a voucher under dispute');
create function pg_temp.link(p_n integer) returns text language sql as $$
  select concat_ws('|', email_status, email_tries, email_next_at - now(), email_error) from public.voucher_links where purchase_id = pg_temp.buy(p_n); $$;
select is(concat_ws('|', public.voucher_link_email_take(pg_temp.buy(13)), pg_temp.link(13)), '[]|pending|0|01:00:00', 'its email waits');
-- Won, with Stripe's events out of order: the close first, the open last.
select is(
  concat_ws('|', public.wallet_dispute_hold_close('dp_8110_13', 'pi_8110_13', 'released') ->> 'outcome', pg_temp.answer(pg_temp.settle(13, p_dispute => 'won')),
            pg_temp.claim(13, pg_temp.ana()), public.wallet_dispute_hold_open('dp_8110_13', 'pi_8110_13') ->> 'outcome', pg_temp.holds(pg_temp.ana())),
  'released|already_paid|claimed|credit|20000|1000|already|20000|1000|0|20000', 'won, it is taken, and a late open holds nothing');
select pg_temp.open(17);
select pg_temp.settle(17, p_dispute => 'won');
select is(concat_ws('|', pg_temp.answer(pg_temp.settle(17, p_dispute => 'needs_response')), pg_temp.state(17)), 'already_paid|ready|20000|1000',
  'an older read of a dispute already won never blocks it again');
update public.wallet_purchases set disputed_at = now() - interval '1 day' where id = pg_temp.buy(17);
select is(concat_ws('|', pg_temp.answer(pg_temp.settle(17, p_dispute => 'needs_response')), pg_temp.state(17)), 'already_paid|disputed|20000|1000',
  'a dispute opened after that one does');
select pg_temp.open(14);
select is(concat_ws('|', pg_temp.answer(pg_temp.settle(14, p_gone => 20000, p_reason => 'dispute_lost', p_dispute => 'lost')), pg_temp.claim(14, pg_temp.ana())),
  'credited|refunded', 'lost, there is nothing to take');
select pg_temp.open(15);
select pg_temp.settle(15, p_gone => 5000, p_reason => 'dispute_lost', p_dispute => 'lost');
select is(pg_temp.claim(15, pg_temp.carla()), 'claimed|credit|15000|750', 'lost in part, the rest is');

-- ━━━ Taking it ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table before_claim as select id, available_at, created_at from public.wallet_entries where purchase_id = pg_temp.buy(1);
select is(concat_ws('|', pg_temp.claim(1, pg_temp.beto(), 'nobody has this'),
                    public.wallet_voucher_claim(pg_temp.hash('key1'), pg_temp.beto(), true) ->> 'code'), 'gone|gone', 'an unknown key, or the other mode, finds nothing');
select is(pg_temp.claim(1, pg_temp.beto()), 'claimed|credit|20000|1000', 'the person who opens the link takes it');
select is(concat_ws('~', pg_temp.ledger(1), pg_temp.holds(pg_temp.beto())), '2|21000|2~20000|1000|0|20000', 'price and bonus are theirs, the price to spend now');
select is_empty(
  $$select 1 from before_claim b join public.wallet_entries e on e.id = b.id where (e.available_at, e.created_at) is distinct from (b.available_at, b.created_at)$$,
  'and taking it moves no date');
select is(
  (select concat_ws('|', p.consumer_id = pg_temp.beto(), p.claimed_at is not null, l.payer_email, l.key_sealed, l.address_hash, l.email_status, l.email_next_at)
     from public.wallet_purchases p join public.voucher_links l on l.purchase_id = p.id where p.id = pg_temp.buy(1)),
  't|t|waiting', 'the address and the key are forgotten');
select is(concat_ws('|', pg_temp.claim(1, pg_temp.beto()), pg_temp.claim(1, pg_temp.ana()), pg_temp.state(1)), 'already_claimed|credit|20000|1000|claimed|taken|20000|1000',
  'the same person again gets the same answer; anyone else is told it is taken');
select is(
  (select concat_ws('|', count(*), max(payload ->> 'amount_cents'), max(payload ->> 'bonus_cents'), max(payload ->> 'bonus_wait_minutes'))
     from public.consumer_notifications where kind = 'credit_arrived' and consumer_id = pg_temp.beto()),
  '1|20000|1000|179', 'they are told once, with the time left for the bonus');
select is((public.pay_bill_quote(pg_temp.beto(), pg_temp.place(1), 'mxn', false, 15000, 0) ->> 'credit_cents')::integer, 15000, 'and a bill takes the credit');

select pg_temp.sold(16, 1, interval '4 hours');
-- As if the webhook had written them when it was paid.
alter table public.wallet_entries disable trigger wallet_entries_append_only;
update public.wallet_entries set created_at = now() - interval '4 hours' where purchase_id = pg_temp.buy(16);
alter table public.wallet_entries enable trigger wallet_entries_append_only;
select is(pg_temp.claim(16, pg_temp.carla()), 'claimed|credit|20000|1000', 'taken after the bonus landed');
select is(
  concat_ws('|', (select payload ->> 'bonus_at' from public.consumer_notifications where kind = 'credit_arrived' and payload ->> 'key' = pg_temp.buy(16)::text),
            (select count(*) from public.wallet_notify_ready_credit_rows(false) n where n.consumer_id = pg_temp.carla()), pg_temp.told('credit_ready', pg_temp.carla())),
  '0|1', 'the cron does not tell them of it again');

-- ━━━ One owner, for good ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_like($$update public.wallet_entries set consumer_id = pg_temp.ana() where purchase_id = pg_temp.buy(3)$$, '%append-only%',
  'credit nobody took is given by nothing but the claim');
update public.wallet_entries set consumer_id = null where purchase_id in (pg_temp.buy(1), pg_temp.id('5c8110'));
update public.wallet_purchases set consumer_id = null where id in (pg_temp.buy(1), pg_temp.id('5c8110'));
select is(pg_temp.claim(1, pg_temp.ana()), 'claimed', 'a voucher whose owner closed their account is never taken again');
select throws_like($$update public.wallet_entries set consumer_id = pg_temp.ana() where purchase_id = pg_temp.id('5c8110')$$, '%append-only%',
  'nor is a customer''s credit');

-- ━━━ A refund after it was taken ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(concat_ws('|', pg_temp.refunded(13, 20000), pg_temp.holds(pg_temp.ana())), 'refunded|0|0|0|0|0', 'reaches the person who holds the credit');

-- ━━━ The email ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create function pg_temp.mail(p_n integer) returns text language sql as $$
  select coalesce(string_agg(concat_ws('|', x ->> 'email', x ->> 'version', x ->> 'key_sealed', x ->> 'kind'), '~'), 'none')
    from jsonb_array_elements(public.voucher_link_email_take(pg_temp.buy(p_n))) x; $$;
create function pg_temp.readdress(p_n integer, p_try integer, p_browser text default null, p_email text default 'new@example.com') returns text language sql as $$
  select coalesce(r ->> 'code', r ->> 'email_version') from public.voucher_link_email_replace(pg_temp.buy(p_n),
    pg_temp.hash(coalesce(p_browser, 'browser' || p_n)), p_email, pg_temp.hash('key' || p_n || 'try' || p_try), 'sealed' || p_n || 'try' || p_try) r; $$;
select pg_temp.sold(20);
select is(concat_ws('~', pg_temp.mail(20), pg_temp.mail(20)), 'payer@example.com|1|sealed20|credit~none', 'an email due is handed out once');
select is(concat_ws('|', public.voucher_link_email_mark(pg_temp.buy(20), 1, 'error', 'down') ->> 'email_status',
                    pg_temp.link(20)),
  'pending|pending|1|00:05:00|down', 'one that failed is tried again in five minutes');
select is(concat_ws('|', pg_temp.readdress(20, 2, 'other'), pg_temp.readdress(20, 2, p_email => 'no'), pg_temp.readdress(20, 2)), 'gone|email|2',
  'only the browser that paid changes the address');
select is(concat_ws('|', public.voucher_link_email_mark(pg_temp.buy(20), 1, 'sent') ->> 'email_status', pg_temp.mail(20)), 'new@example.com|2|sealed20try2|credit',
  'the email to the old address no longer counts, and the new one goes out');
select is(public.voucher_link_email_mark(pg_temp.buy(20), 2, 'sent') ->> 'email_status', 'sent', 'sent');
select is(concat_ws('|', pg_temp.readdress(20, 3), pg_temp.readdress(20, 4), pg_temp.readdress(20, 5)), '3|4|too_many_changes', 'three changes and no more');
select is(concat_ws('|', pg_temp.claim(20, pg_temp.carla()), pg_temp.claim(20, pg_temp.carla(), 'key20try4'), pg_temp.readdress(20, 6), pg_temp.mail(20)),
  'gone|claimed|credit|20000|1000|claimed|none', 'the first link is dead, the last one works, and a voucher taken is not emailed');
select pg_temp.sold(21);
update public.voucher_links set email_tries = 8, email_next_at = now() where purchase_id = pg_temp.buy(21);
select is(concat_ws('|', pg_temp.mail(21), pg_temp.mail(11), pg_temp.link(21), pg_temp.link(11)),
  'none|none|failed|8|waiting|0', 'after eight tries it stops, and a refunded one is not emailed');

-- ━━━ The place's Merchant account ended ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create function pg_temp.account() returns uuid language sql as $$ select id from public.commerce_accounts where place_id = pg_temp.place(4) and number = 1; $$;
create function pg_temp.debt() returns text language sql as $$
  select concat_ws('|', a.status, a.owed_cents,
           (select string_agg(coalesce(case r.consumer_id when pg_temp.ana() then 'ana' when pg_temp.beto() then 'beto' when pg_temp.carla() then 'carla' end, 'nobody')
                              || ' ' || r.amount_cents, '|' order by r.consumer_id nulls first) from public.commerce_refunds r where r.commerce_account_id = a.id))
    from public.commerce_accounts a where a.id = pg_temp.account(); $$;
create function pg_temp.whole() returns void language plpgsql as $$
begin
  set constraints public.commerce_refunds_whole, public.commerce_accounts_refunds_whole immediate;
  set constraints public.commerce_refunds_whole, public.commerce_accounts_refunds_whole deferred;
end $$;
delete from public.consumer_notifications;
select pg_temp.sold(g, 4) from generate_series(41, 45) g;
select pg_temp.open(46, 4);
update public.app_config set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"commerce_terminate": true, "global_payouts": true}'::jsonb where id = 1;
create function pg_temp.ends() returns text language sql as $$
  select pg_temp.answer(r - 'ok') from public.commerce_account_terminate(pg_temp.place(4), pg_temp.account(), 105000, false, pg_temp.owner(), 'owner', null) r; $$;
select is(pg_temp.ends(), 'purchase_in_flight', 'an unpaid one blocks the end');
update public.wallet_purchases set status = 'expired' where id = pg_temp.buy(46);
select pg_temp.ends();
select is(pg_temp.debt(), 'payment_due|105000|nobody 105000', 'five nobody took are one refund that names nobody');
select is(concat_ws('|', pg_temp.claim(41, pg_temp.ana()), pg_temp.debt()), 'claimed|refund|20000|1000|payment_due|105000|nobody 84000|ana 21000',
  'taken before the place pays, it is that person''s refund, and the debt is the same');
select is(concat_ws('|', pg_temp.told('credit_locked', pg_temp.ana()), pg_temp.told('credit_arrived', pg_temp.ana())), '1|0', 'they hear of a refund, never of credit');
update public.commerce_accounts set status = 'clearing' where id = pg_temp.account();
select is(concat_ws('|', pg_temp.claim(42, pg_temp.beto()), pg_temp.debt(), pg_temp.told('refund_funded', pg_temp.beto())),
  'claimed|refund|20000|1000|clearing|105000|nobody 63000|ana 21000|beto 21000|1', 'taken after the place paid, it is theirs too');
select throws_ok($$update public.commerce_refunds set amount_cents = amount_cents - 1 where consumer_id is null$$, '23514', null, 'nothing else moves a refund the place paid');
-- One paid late, after the place paid Mesita: not in what the place paid.
update public.commerce_accounts set status = 'settled', settled_at = now() - interval '1 hour' where id = pg_temp.account();
update public.wallet_purchases set paid_at = now() - interval '1 day' where id in (select pg_temp.buy(g) from generate_series(43, 45) g);
select pg_temp.settle(46);
create function pg_temp.finding(p_n integer) returns text language sql as $$
  select concat_ws('|', subject_kind, livemode, detail ->> 'reason', detail ->> 'currency', detail ->> 'amount_cents')
    from public.wallet_reconcile_findings where check_key = 'voucher_unclaimed_after_close' and subject_id = pg_temp.buy(p_n); $$;
select is(
  concat_ws('|', pg_temp.claim(46, pg_temp.carla()), pg_temp.debt(), pg_temp.finding(46)),
  'place_closed|settled|105000|nobody 63000|ana 21000|beto 21000|purchase|f|paid_late|mxn|21000', 'one paid after that takes nobody else''s refund, and staff hear of it');
-- Ana's refund is on its way: hers is fixed.
insert into public.payees (id, consumer_id, livemode, stripe_recipient_id, stripe_payout_method_id, ready) values
  (gen_random_uuid(), pg_temp.ana(), false, 'acct_8110a', 'bank_1', true);
update public.payout_config set refund_account = 'fa_refunds_8110' where livemode = false;
select is(
  concat_ws('|', public.refund_payout_open(gen_random_uuid(), pg_temp.ana(), false, 'refund',
      array(select id from public.commerce_refunds where consumer_id = pg_temp.ana()), 21000, 'mxn', pg_temp.staff()) ->> 'result',
    pg_temp.claim(43, pg_temp.ana()), pg_temp.state(43), pg_temp.claim(43, pg_temp.beto()), pg_temp.debt()),
  'opened|place_closed|ready|20000|1000|claimed|refund|20000|1000|settled|105000|nobody 42000|ana 21000|beto 42000',
  'whose refund was already sent takes no more, and the voucher stays there for another account');
select lives_ok('select pg_temp.whole()', 'through all of it the refunds sum to the debt');

-- ━━━ Never the other mechanism ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select count(*)::integer from public.wallet_gifts where place_id in (select pg_temp.place(g) from generate_series(1, 5) g))
    + (select count(*)::integer from public.wallet_entries where place_id in (select pg_temp.place(g) from generate_series(1, 5) g)
        and kind not in ('voucher', 'bonus', 'reversal')),
  0, 'no gift row and no gift entry: a voucher, from start to end');

select * from finish();
rollback;
