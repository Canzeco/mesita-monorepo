-- MESITA-7718 — The Special sale: a guest buys special_small or special_big,
-- the credit comes whole out of the oldest advance with room, and standard
-- and Special capacity never take each other's room.
--
-- What a failure here would cost: a voucher sold with no advance behind it,
-- or split across two; a bonus or a share that is not the configured one
-- charged to a guest; Special credit eating a place's balance limit (or the
-- reverse); a place owing its guests more than the two limits together; or a
-- sale going through while the switch is off.

begin;

create extension if not exists pgtap with schema public;

select plan(52);

-- ── The Special fixture ────────────────────────────────────────────────────
-- The same block opens every special_*.test.sql (pgTAP files share nothing,
-- so it is repeated, not included): a place with an open Commerce account, a
-- live special line and, through pg_temp.advance, a selling advance.
create function pg_temp.id(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid; $$;
create function pg_temp.admin() returns uuid language sql immutable as $$ select pg_temp.id('ad7718'); $$;
-- The owner of every fixture place: an advance is paid to the Stripe account
-- its place's owner confirmed (MESITA-7767).
create function pg_temp.owner() returns uuid language sql immutable as $$ select pg_temp.id('0b7718'); $$;
create function pg_temp.guest(n int) returns uuid language sql immutable as $$ select pg_temp.id('a' || n || '7718'); $$;
create function pg_temp.place(n int) returns uuid language sql immutable as $$ select pg_temp.id('f' || n || '7718'); $$;

insert into auth.users (id) select pg_temp.admin() union all select pg_temp.owner() union all select pg_temp.guest(n) from generate_series(1, 8) n;
insert into public.consumers (id) select pg_temp.admin() union all select pg_temp.owner() union all select pg_temp.guest(n) from generate_series(1, 8) n
  on conflict do nothing;

-- The terms these tests count with, whatever the database holds: bonus
-- 33.33%, the place keeps 10%. A Small is MX$200.00 + MX$66.66 = 26,666 of
-- credit with a share of 18,000; a Big is MX$2,000.00 + MX$666.60 = 266,660
-- with a share of 180,000.
update public.app_config set special_config = '{"bonus_bps": 3333, "place_share_bps": 1000}'::jsonb where id = 1;
create function pg_temp.collect(p_on boolean) returns void language sql as $$
  update public.app_config
     set money_config = coalesce(money_config, '{}'::jsonb) || jsonb_build_object('collect_special_share', p_on)
   where id = 1; $$;

-- A live line of one kind, signed p_ago ago (the older line is repaid first).
create function pg_temp.line(p_place uuid, p_kind text, p_cents bigint, p_ago interval) returns uuid language sql as $$
  insert into public.place_credit_lines (place_id, livemode, kind, request_id, currency, fx_source, local_cents,
                                         fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status,
                                         signed_at, decided_at)
  values (p_place, false, p_kind, gen_random_uuid(), 'mxn', 'manual', p_cents, 500, 500, 500,
          'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved',
          now() - p_ago, now() - p_ago)
  returning id; $$;
-- Place n, in pesos, with an open Commerce account and its lines. The special
-- line is the older one unless p_standard_first.
create function pg_temp.special_place(n int, p_standard_cents bigint, p_special_cents bigint, p_standard_first boolean default false)
 returns uuid language plpgsql as $$
begin
  insert into public.places (id, slug, status, content_status, currency, name)
  values (pg_temp.place(n), 'mesita-7718-' || n, 'active', 'generating', 'MXN', 'Special Probe ' || n);
  insert into public.place_members (place_id, consumer_id, role, method) values (pg_temp.place(n), pg_temp.owner(), 'owner', 'review');
  insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
  values (pg_temp.place(n), 'acct_test_7718_' || n, false, true);
  if p_special_cents > 0 then
    perform pg_temp.line(pg_temp.place(n), 'special', p_special_cents, case when p_standard_first then interval '2 days' else interval '3 days' end);
  end if;
  if p_standard_cents > 0 then
    perform pg_temp.line(pg_temp.place(n), 'standard', p_standard_cents, case when p_standard_first then interval '3 days' else interval '2 days' end);
  end if;
  return pg_temp.place(n);
end $$;
-- An advance at place n, as admin-special-advance-record records it: paid to
-- the place's own Stripe account.
create function pg_temp.advance(n int, p_paid bigint, p_face bigint, p_ref text) returns jsonb language sql as $$
  select public.special_advance_record(pg_temp.place(n), false, p_paid, p_face, p_ref, pg_temp.admin(), 'acct_test_7718_' || n); $$;
create function pg_temp.adv_id(p_ref text) returns uuid language sql as $$
  select id from public.special_advances where paid_reference = p_ref; $$;
-- An advance as status:sold:left.
create function pg_temp.adv(p_ref text) returns text language sql as $$
  select status || ':' || sold_cents || ':' || (face_cents - sold_cents) from public.special_advances where paid_reference = p_ref; $$;
-- One purchase opened as voucher-open.ts sends it; p_request is its handle.
create function pg_temp.buy(p_guest int, p_place int, p_key text, p_amount int, p_bonus int, p_share int, p_request text,
                            p_followers jsonb default '[]'::jsonb) returns jsonb language sql as $$
  select public.wallet_open_purchase(
    jsonb_build_object('consumer_id', pg_temp.guest(p_guest), 'place_id', pg_temp.place(p_place),
      'amount_cents', p_amount, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_7718_' || p_place,
      'voucher', p_key, 'bonus_cents', p_bonus, 'application_fee_cents', p_share,
      'request_id', pg_temp.id(p_request), 'pay_source', 'card'),
    p_followers, null); $$;
create function pg_temp.small(p_guest int, p_place int, p_request text) returns text language sql as $$
  select coalesce(pg_temp.buy(p_guest, p_place, 'special_small', 20000, 6666, 18000, p_request) ->> 'code', 'ok'); $$;
create function pg_temp.big(p_guest int, p_place int, p_request text) returns text language sql as $$
  select coalesce(pg_temp.buy(p_guest, p_place, 'special_big', 200000, 66660, 180000, p_request) ->> 'code', 'ok'); $$;
create function pg_temp.standard(p_guest int, p_place int, p_key text, p_amount int, p_request text) returns text language sql as $$
  select coalesce(pg_temp.buy(p_guest, p_place, p_key, p_amount, 0, 0, p_request) ->> 'code', 'ok'); $$;
create function pg_temp.pid(p_request text) returns uuid language sql as $$
  select id from public.wallet_purchases where request_id = pg_temp.id(p_request); $$;
-- Stripe says paid: price and bonus land at once.
create function pg_temp.pay(p_request text) returns text language sql as $$
  select public.wallet_credit_purchase(pg_temp.pid(p_request), 'pi_test_7718_' || p_request,
                                       now() - interval '1 minute', now() - interval '1 minute') ->> 'outcome'; $$;
-- The direct update the Edge Functions and the settle cron make (purchases.ts).
create function pg_temp.ends(p_request text, p_status text) returns void language sql as $$
  update public.wallet_purchases set status = p_status, updated_at = now() where id = pg_temp.pid(p_request); $$;
-- What a line of one kind owes at place n (the sum of its links).
create function pg_temp.owed(n int, p_kind text) returns bigint language sql as $$
  select coalesce(sum(k.amount_cents), 0)::bigint
    from public.place_credit_lines l
    join public.wallet_entry_lines k on k.line_id = l.id
   where l.place_id = pg_temp.place(n) and l.kind = p_kind; $$;
create function pg_temp.standard_out(n int) returns bigint language sql as $$
  select public.place_standard_outstanding(pg_temp.place(n), 'mxn', false); $$;
create function pg_temp.total_out(n int) returns bigint language sql as $$
  select public.wallet_place_outstanding(pg_temp.place(n), 'mxn', false)::bigint; $$;
-- ── End of the Special fixture ─────────────────────────────────────────────

select pg_temp.special_place(1, 100000, 200000);        -- balance limit MX$1,000, Special capacity MX$2,000
select pg_temp.special_place(2, 0, 5000000);            -- Special capacity only, MX$50,000
select pg_temp.special_place(3, 100000, 100000);        -- the special line that ends
select pg_temp.special_place(4, 100000, 100000, true);  -- the standard line is the older one
select pg_temp.special_place(5, 100000, 0);             -- no special line

create function pg_temp.spend(p_guest int, p_place int, p_cents int) returns void language plpgsql as $$
declare
  v uuid := gen_random_uuid();
begin
  insert into public.wallet_payments (id, consumer_id, place_id, amount_cents, credit_cents, card_cents, currency, status, paid_at)
  values (v, pg_temp.guest(p_guest), pg_temp.place(p_place), p_cents, p_cents, 0, 'mxn', 'paid', now());
  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode)
  values (pg_temp.guest(p_guest), pg_temp.place(p_place), 'spend', -p_cents, 'mxn', v, false);
end $$;
create function pg_temp.left_of(n int) returns text language sql as $$
  select special_small_left || ':' || special_big_left
    from public.place_special_left_batch(array[pg_temp.place(n)], false); $$;
create function pg_temp.bought(p_guest int, p_place int) returns bigint language sql as $$
  select count(*) from public.wallet_purchases
   where consumer_id = pg_temp.guest(p_guest) and place_id = pg_temp.place(p_place); $$;

-- Two advances at place 1, the older first: MX$600 of credit (two Smalls and
-- MX$66.68 over), then MX$466.66 (one Small and MX$200 over).
select is(
  array[pg_temp.advance(1, 30000, 60000, 'REF-7718-A') ->> 'status', pg_temp.advance(1, 20000, 46666, 'REF-7718-B') ->> 'status',
        pg_temp.advance(2, 300000, 600000, 'REF-7718-C') ->> 'status', pg_temp.advance(3, 26666, 53332, 'REF-7718-D') ->> 'status',
        pg_temp.advance(4, 40000, 80000, 'REF-7718-E') ->> 'status'],
  array['selling', 'selling', 'selling', 'selling', 'selling'], 'the advances are recorded and selling');

-- ━━━ Off until the switch is on ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.collect(false);
select is(pg_temp.buy(1, 1, 'special_small', 20000, 6666, 18000, 'b00'), '{"ok": false, "code": "special_off"}'::jsonb,
  'collect_special_share off: no Special voucher is sold (special_off)');
update public.app_config set money_config = money_config - 'collect_special_share' where id = 1;
select is(pg_temp.small(1, 1, 'b00'), 'special_off', 'absent is off');
select is(array[pg_temp.bought(1, 1)::text, pg_temp.adv('REF-7718-A')], array['0', 'selling:0:60000'],
  'and nothing was written: no purchase, the advance untouched');
select pg_temp.collect(true);

-- ━━━ What is refused before anything is read or written ━━━━━━━━━━━━━━━━━━━

select is(pg_temp.left_of(1), '3:0', 'N left: two Smalls in the first advance, one in the second, no Big in either');
select is(
  pg_temp.buy(1, 1, 'special_small', 20000, 6666, 18000, 'b01',
    jsonb_build_array(jsonb_build_object('consumer_id', pg_temp.guest(1), 'place_id', pg_temp.place(1), 'amount_cents', 20000,
      'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_7718_1', 'voucher', 'voucher_200',
      'bonus_cents', 2000, 'application_fee_cents', 1000))),
  '{"ok": false, "code": "special_alone", "field": "items"}'::jsonb, 'a Special voucher is never bought beside another voucher');
select is(
  pg_temp.buy(1, 1, 'voucher_200', 20000, 2000, 1000, 'b02',
    jsonb_build_array(jsonb_build_object('consumer_id', pg_temp.guest(1), 'place_id', pg_temp.place(1), 'amount_cents', 20000,
      'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_7718_1', 'voucher', 'special_small',
      'bonus_cents', 6666, 'application_fee_cents', 18000))) ->> 'code',
  'special_alone', 'nor as the second unit of a standard purchase');
select is(pg_temp.buy(1, 1, 'special_small', 20000, 6667, 18000, 'b03'),
  '{"ok": false, "code": "share_mismatch", "field": "bonus_cents", "expected_cents": 6666}'::jsonb,
  'a bonus that is not 33.33% of the price, floored, is refused');
select is(pg_temp.buy(1, 1, 'special_small', 20000, 6666, 17999, 'b04'),
  '{"ok": false, "code": "share_mismatch", "field": "application_fee_cents", "expected_cents": 18000}'::jsonb,
  'a share that is not the price less the place''s 10% is refused');
select is(pg_temp.buy(1, 5, 'special_small', 20000, 6666, 18000, 'b05'),
  '{"ok": false, "code": "special_unavailable", "reason": "no_special_capacity"}'::jsonb,
  'a place with no live special line sells no Special voucher');
select is(pg_temp.big(1, 1, 'b06'), 'special_sold_out', 'a Big fits in neither advance: sold out, though MX$1,066.66 of face is left in all');
select is(array[pg_temp.bought(1, 1)::text, pg_temp.bought(1, 5)::text, pg_temp.adv('REF-7718-A'), pg_temp.adv('REF-7718-B')],
  array['0', '0', 'selling:0:60000', 'selling:0:46666'], 'no refusal wrote a row or moved an advance');

-- ━━━ The draw-down ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.small(1, 1, 'b10'), 'ok', 'guest 1 buys a Small');
select is(
  (select array[voucher, status, amount_cents::text, bonus_cents::text, application_fee_cents::text,
                (special_advance_id = pg_temp.adv_id('REF-7718-A'))::text, given_back_cents::text]
     from public.wallet_purchases where id = pg_temp.pid('b10')),
  array['special_small', 'opening', '20000', '6666', '18000', 'true', '0'],
  'the row is a Special purchase on the oldest advance, with its bonus and Mesita''s share');
select is(pg_temp.adv('REF-7718-A'), 'selling:26666:33334', 'the advance gave price and bonus, MX$266.66');
select is(array[pg_temp.standard_out(1), pg_temp.total_out(1), public.wallet_bid_place_room(pg_temp.place(1), false)],
  array[0, 26666, 100000]::bigint[],
  'the place owes MX$266.66 more and its standard room is untouched: a Special sale takes none of the balance limit');
select is(
  (select outstanding_cents || ':' || limit_cents from public.place_credit_room_batch(array[pg_temp.place(1)], false)),
  '0:100000', 'the room every guest page reads says the same');
select is(pg_temp.pay('b10'), 'credited', 'Stripe says paid');
select is(array[pg_temp.owed(1, 'special'), pg_temp.owed(1, 'standard'), pg_temp.standard_out(1), pg_temp.total_out(1)],
  array[26666, 0, 0, 26666]::bigint[], 'its credit is linked to the special line, never the standard one');
select is(
  (select array[share_owed_cents, given_back_cents] from public.wallet_purchases where id = pg_temp.pid('b10')),
  array[18000, 0]::bigint[], 'paid on a charge that did not carry the share: the place owes Mesita its MX$180');

select is(array[pg_temp.small(2, 1, 'b11'), pg_temp.adv('REF-7718-A')], array['ok', 'sold_out:53332:6668'],
  'the second Small empties the first advance: MX$66.68 is left, no Small fits, it is sold out');
select is(array[pg_temp.small(3, 1, 'b12'), pg_temp.adv('REF-7718-A'), pg_temp.adv('REF-7718-B')],
  array['ok', 'sold_out:53332:6668', 'sold_out:26666:20000'], 'the third comes whole out of the second advance');
select is(pg_temp.left_of(1), '0:0', 'none left');
select is(pg_temp.buy(4, 1, 'special_small', 20000, 6666, 18000, 'b13'),
  '{"ok": false, "code": "special_sold_out", "voucher": "special_small", "left_count": 0}'::jsonb,
  'MX$266.68 of face is left across the two advances, more than a Small: it is never split, so the sale is refused');
select is(array[pg_temp.bought(4, 1)::text, pg_temp.adv('REF-7718-A'), pg_temp.adv('REF-7718-B')],
  array['0', 'sold_out:53332:6668', 'sold_out:26666:20000'], 'and the refusal wrote nothing');
select is(pg_temp.small(2, 1, 'b14') || ':' || pg_temp.bought(2, 1), 'duplicate:1', 'a guest with a Small still being paid resumes it: no second row');

-- ━━━ Standard and Special do not take each other's room ━━━━━━━━━━━━━━━━━━━

select is(array[pg_temp.standard_out(1), pg_temp.total_out(1)], array[0, 79998]::bigint[],
  'three Smalls sold: MX$799.98 owed, none of it against the balance limit');
select is(pg_temp.standard(5, 1, 'voucher_1000', 100001, 'b20'), 'place_cap', 'a standard sale one cent over the balance limit is refused, Special capacity or not');
select is(pg_temp.standard(5, 1, 'voucher_1000', 100000, 'b21'), 'ok', 'the whole balance limit is still there to sell');
select is(array[pg_temp.standard_out(1), pg_temp.total_out(1)], array[100000, 179998]::bigint[], 'and now it is used');
select is(array[pg_temp.adv('REF-7718-A'), pg_temp.adv('REF-7718-B'), pg_temp.owed(1, 'special')::text],
  array['sold_out:53332:6668', 'sold_out:26666:20000', '26666'], 'the standard sale moved no advance and no special link');
select is(pg_temp.pay('b21'), 'credited', 'paid');
select is(array[pg_temp.owed(1, 'standard'), pg_temp.owed(1, 'special')], array[100000, 26666]::bigint[],
  'its credit is linked to the standard line only');

-- ━━━ A Big, and the guest's own limit ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.left_of(2), '22:2', 'MX$6,000 of face: 22 Smalls or 2 Bigs');
select is(array[pg_temp.big(1, 2, 'b30'), pg_temp.adv('REF-7718-C')], array['ok', 'selling:266660:333340'],
  'a Big takes MX$2,666.60 and the advance keeps selling');
-- Guest 6 is being charged for a purchase that leaves one cent less than a
-- Special Big of room under the guest limit (10 Bigs with their bonus).
insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher,
                                     bonus_cents, application_fee_cents, stripe_checkout_session_id)
values (pg_temp.guest(6), pg_temp.place(2), (public.guest_credit_limit('mxn') - 266660 + 1)::integer, 'mxn', 'open',
        'acct_test_7718_2', 'voucher_5000', 0, 0, 'cs_test_7718_hold');
select is(pg_temp.buy(6, 2, 'special_big', 200000, 66660, 180000, 'b31'),
  jsonb_build_object('ok', false, 'code', 'guest_cap', 'held_cents', public.guest_credit_limit('mxn') - 266660 + 1,
                     'limit_cents', public.guest_credit_limit('mxn')),
  'a Special voucher counts toward the guest''s limit like any other: one cent over is guest_cap');
select is(pg_temp.adv('REF-7718-C'), 'selling:266660:333340', 'and the advance gave nothing');
update public.wallet_purchases set amount_cents = amount_cents - 1 where stripe_checkout_session_id = 'cs_test_7718_hold';
select is(array[pg_temp.big(6, 2, 'b32'), pg_temp.adv('REF-7718-C')], array['ok', 'selling:533320:66680'], 'exactly the limit opens');

-- ━━━ The two limits together ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Place 3 sold two Smalls; then its advance closed and its special line
-- ended. The Special credit is still owed, and the two limits together are
-- now the balance limit alone.
select is(array[pg_temp.small(1, 3, 'b40'), pg_temp.pay('b40'), pg_temp.small(2, 3, 'b41'), pg_temp.pay('b41'), pg_temp.adv('REF-7718-D')],
  array['ok', 'credited', 'ok', 'credited', 'sold_out:53332:0'], 'two Smalls sold and paid: the advance is used up to the cent');
select is(public.special_advance_set_status(pg_temp.adv_id('REF-7718-D'), 'close', 'Done', pg_temp.admin()) ->> 'status', 'closed', 'the advance is closed');
update public.place_credit_lines set ended_at = now(), end_note = 'Ended' where place_id = pg_temp.place(3) and kind = 'special';
select is(array[public.place_special_limit(pg_temp.place(3), false), pg_temp.standard_out(3), pg_temp.total_out(3)],
  array[0, 0, 53332]::bigint[], 'no Special capacity is live; MX$533.32 of Special credit is still owed, none of it against the balance limit');
select is(pg_temp.standard(3, 3, 'voucher_1000', 46669, 'b42'), 'place_cap',
  'a standard sale that fits the balance limit but takes everything owed past the two limits together is refused');
select is(pg_temp.standard(3, 3, 'voucher_1000', 46668, 'b43'), 'ok', 'up to the sum it opens');
select pg_temp.ends('b43', 'failed');
select pg_temp.spend(1, 3, 20000);
select is(array[pg_temp.owed(3, 'special'), pg_temp.total_out(3)], array[33332, 33332]::bigint[],
  'guest 1 pays a bill with MX$200 of it: the ended special line is repaid, it is the only line owed');
select is(pg_temp.standard(3, 3, 'voucher_1000', 66668, 'b44'), 'ok', 'and that much more standard credit can be sold');

-- ━━━ A spend repays the oldest owed line, of either kind ━━━━━━━━━━━━━━━━━━

-- Place 4: the standard line is the older one. Guest 2 holds MX$1,000 of
-- standard credit, guest 1 a Small; guest 1 spends the Small.
select is(array[pg_temp.standard(2, 4, 'voucher_1000', 100000, 'b50'), pg_temp.pay('b50'), pg_temp.small(1, 4, 'b51'), pg_temp.pay('b51')],
  array['ok', 'credited', 'ok', 'credited'], 'a standard MX$1,000 and a Small, both paid');
select is(array[pg_temp.owed(4, 'standard'), pg_temp.owed(4, 'special'), pg_temp.standard_out(4), pg_temp.total_out(4)],
  array[100000, 26666, 100000, 126666]::bigint[], 'each is linked to the line of its kind');
select pg_temp.spend(1, 4, 26666);
select is(array[pg_temp.owed(4, 'standard'), pg_temp.owed(4, 'special'), pg_temp.standard_out(4), pg_temp.total_out(4)],
  array[73334, 26666, 73334, 100000]::bigint[],
  'the spend repaid the oldest owed line, the standard one: credit carries no kind once it is in the wallet, so the split drifts');
select is(pg_temp.standard(3, 4, 'voucher_1000', 26667, 'b52'), 'place_cap', 'the standard room is what the lines say, MX$266.66, and one cent over is refused');
select is(array[pg_temp.standard(3, 4, 'voucher_1000', 26666, 'b53'), pg_temp.pay('b53')], array['ok', 'credited'], 'MX$266.66 more standard credit is sold');
select is(array[pg_temp.owed(4, 'standard'), pg_temp.owed(4, 'special'), pg_temp.total_out(4)],
  array[100000, 26666, 126666]::bigint[], 'everything owed stays under the two limits together, MX$2,000');
select is(
  (select (r ->> 'code') || ':' || (r ->> 'max_face_cents') || ':' || (r ->> 'linked_owed_cents') || ':' || (r ->> 'open_face_cents')
     from pg_temp.advance(4, 10000, 20001, 'REF-7718-F') r),
  'special_limit_exceeded:20000:26666:53334',
  'and a new advance still counts the Small against Special capacity: 1,000 less 266.66 linked less 533.34 of open face');

select * from finish();
rollback;
