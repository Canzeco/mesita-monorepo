-- MESITA-7718 — The give-back and Mesita's share: credit that was sold and
-- not kept returns to its advance, a late payment takes it again, and what
-- is owed for the share is restated on every refund and fee event.
--
-- What a failure here would cost: an advance credited twice for one failed
-- payment, so Mesita sells credit it never paid for; a paid guest refused
-- credit because the face was sold again; a capacity line pushed below zero;
-- a share Mesita owes a place (or a place owes Mesita) lost or counted twice;
-- or a replayed Stripe event clearing a debt twice.

begin;

create extension if not exists pgtap with schema public;

select plan(68);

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

select pg_temp.special_place(1, 100000, 300000);   -- the special line is the older one
select pg_temp.special_place(2, 0, 300000);
select pg_temp.special_place(3, 100000, 100000);   -- the special line is the older one
select pg_temp.collect(true);

create function pg_temp.spend(p_guest int, p_place int, p_cents int) returns void language plpgsql as $$
declare
  v uuid := gen_random_uuid();
begin
  insert into public.wallet_payments (id, consumer_id, place_id, amount_cents, credit_cents, card_cents, currency, status, paid_at)
  values (v, pg_temp.guest(p_guest), pg_temp.place(p_place), p_cents, p_cents, 0, 'mxn', 'paid', now());
  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, payment_id, livemode)
  values (pg_temp.guest(p_guest), pg_temp.place(p_place), 'spend', -p_cents, 'mxn', v, false);
end $$;
-- Stripe refunded p_cents of the price so far (cumulative), as the webhook says it.
create function pg_temp.refund(p_request text, p_cents int) returns text language sql as $$
  select concat_ws(':', r ->> 'outcome', r ->> 'status', r ->> 'reversed_cents', r ->> 'uncovered_cents')
    from public.wallet_refund_purchase(pg_temp.pid(p_request), p_cents) r; $$;
-- A purchase as given back : share owed : share owed back : fee refunded : settled.
create function pg_temp.row_of(p_request text) returns text language sql as $$
  select concat_ws(':', status, given_back_cents, coalesce(share_owed_cents::text, '-'), coalesce(share_return_owed_cents::text, '-'),
                   fee_refunded_cents, share_return_settled_cents)
    from public.wallet_purchases where id = pg_temp.pid(p_request); $$;
create function pg_temp.fee_event(p_request text, p_event text, p_cents bigint) returns jsonb language sql as $$
  select public.special_fee_refunded_apply(pg_temp.pid(p_request), p_event, p_cents); $$;

select is(
  array[pg_temp.advance(1, 40000, 80000, 'REF-7718-G') ->> 'status', pg_temp.advance(2, 15000, 30000, 'REF-7718-H') ->> 'status',
        pg_temp.advance(3, 30000, 60000, 'REF-7718-K') ->> 'status'],
  array['selling', 'selling', 'selling'], 'the advances are recorded and selling');

-- ━━━ A purchase that is never paid gives its credit back ━━━━━━━━━━━━━━━━━━━

select is(array[pg_temp.small(1, 1, 'c01'), pg_temp.adv('REF-7718-G')], array['ok', 'selling:26666:53334'], 'guest 1 opens a Small');
select pg_temp.ends('c01', 'expired');
select is(array[pg_temp.adv('REF-7718-G'), pg_temp.row_of('c01')], array['selling:0:80000', 'expired:26666:-:-:0:0'],
  'it expires: price and bonus go back to the advance, and the row says how much');
select is(
  array[internal.special_give_back(pg_temp.pid('c01'), 26666), internal.special_give_back(pg_temp.pid('c01'), 1)],
  array[0, 0]::bigint[], 'a second give-back gives nothing: never more than the purchase sold');
select is(pg_temp.adv('REF-7718-G'), 'selling:0:80000', 'and the advance is not credited twice');
select is(array[pg_temp.small(2, 1, 'c02'), pg_temp.adv('REF-7718-G')], array['ok', 'selling:26666:53334'], 'guest 2 opens a Small');
select pg_temp.ends('c02', 'needs_review');
select is(pg_temp.adv('REF-7718-G'), 'selling:26666:53334', 'under review keeps its credit: the payment may still arrive');
select pg_temp.ends('c02', 'failed');
select is(array[pg_temp.adv('REF-7718-G'), pg_temp.row_of('c02')], array['selling:0:80000', 'failed:26666:-:-:0:0'],
  'it fails: the credit goes back');
select is(
  array[internal.special_give_back(pg_temp.id('ffff'), 100), internal.special_give_back(pg_temp.pid('c02'), 0),
        internal.special_give_back(null, 100)],
  array[0, 0, 0]::bigint[], 'no purchase, or nothing to give: 0, never an error');

-- ━━━ Sold out, then selling again ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(array[pg_temp.small(1, 2, 'c10'), pg_temp.adv('REF-7718-H')], array['ok', 'sold_out:26666:3334'],
  'an advance of MX$300 holds one Small: sold out');
select is(pg_temp.small(2, 2, 'c11'), 'special_sold_out', 'the next guest is refused');
select pg_temp.ends('c10', 'failed');
select is(pg_temp.adv('REF-7718-H'), 'selling:0:30000', 'the payment fails: the advance sells again');
select is(array[pg_temp.small(2, 2, 'c11'), pg_temp.pay('c11'), pg_temp.adv('REF-7718-H')], array['ok', 'credited', 'sold_out:26666:3334'],
  'guest 2 buys the Small that came back, and pays');

-- ━━━ Paid late, after the face was sold again ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.pay('c10'), 'credited', 'guest 1''s payment arrives after all: the money is taken, so the credit is never refused');
select is(array[pg_temp.adv('REF-7718-H'), pg_temp.row_of('c10')], array['sold_out:53332:-23332', 'paid:0:18000:-:0:0'],
  'the same advance carries it again, MX$233.32 past its face, and the purchase holds its credit again');
select is(array[pg_temp.owed(2, 'special'), pg_temp.total_out(2)], array[53332, 53332]::bigint[], 'both Smalls are on the ledger, linked to the special line');
select is(
  (select (a ->> 'over_face_cents') || ':' || (a ->> 'remaining_face_cents') || ':' || (a ->> 'status') || ':' || jsonb_array_length(a -> 'purchases')
     from jsonb_array_elements(public.special_advances_list(pg_temp.place(2), false) -> 'advances') a),
  '23332:0:sold_out:2', 'the admin list shows the amount over the face');
select is(pg_temp.small(3, 2, 'c12'), 'special_sold_out', 'and the advance sells nothing more');

-- ━━━ A refund gives the reversed credit back ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(array[pg_temp.small(3, 1, 'c20'), pg_temp.pay('c20'), pg_temp.adv('REF-7718-G'), pg_temp.owed(1, 'special')::text],
  array['ok', 'credited', 'selling:26666:53334', '26666'], 'guest 3 buys a Small and pays');
select is(pg_temp.refund('c20', 20000), 'applied:refunded:26666:0', 'refunded in full: price and bonus are reversed');
select is(array[pg_temp.adv('REF-7718-G'), pg_temp.owed(1, 'special')::text, pg_temp.row_of('c20')],
  array['selling:0:80000', '0', 'refunded:26666:0:-:18000:0'],
  'the credit is back in the advance, the special line is repaid, and no share is owed on a sale that was undone');
select is(pg_temp.refund('c20', 20000), 'already_applied', 'the same refund again');
select is(array[pg_temp.adv('REF-7718-G'), pg_temp.row_of('c20')], array['selling:0:80000', 'refunded:26666:0:-:18000:0'], 'changes nothing');

-- Part of the credit was spent before the refund.
select is(array[pg_temp.small(4, 1, 'c21'), pg_temp.pay('c21')], array['ok', 'credited'], 'guest 4 buys a Small and pays');
select pg_temp.spend(4, 1, 10000);
select is(pg_temp.owed(1, 'special'), 16666::bigint, 'and pays a bill with MX$100 of it: the special line is owed MX$166.66');
select is(pg_temp.refund('c21', 20000), 'applied:needs_review:16666:10000', 'the refund reverses what the guest still holds; the spent MX$100 is uncovered');
select is(array[pg_temp.adv('REF-7718-G'), pg_temp.owed(1, 'special')::text, pg_temp.row_of('c21')],
  array['selling:10000:70000', '0', 'needs_review:16666:0:-:18000:0'],
  'only the reversed credit goes back: the advance still carries the MX$100 that was spent, and no line goes below zero');

-- ━━━ A reversal never takes a line below zero ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Place 3: the special line is the older one. Guest 1 holds a Small; guest 2
-- holds MX$600 of standard credit and spends MX$400: the spend repays the
-- oldest owed line, the special one, to zero, then the standard one.
select is(array[pg_temp.small(1, 3, 'c30'), pg_temp.pay('c30'), pg_temp.standard(2, 3, 'voucher_1000', 60000, 'c31'), pg_temp.pay('c31')],
  array['ok', 'credited', 'ok', 'credited'], 'a Small and a standard MX$600, both paid');
select pg_temp.spend(2, 3, 40000);
select is(array[pg_temp.owed(3, 'special'), pg_temp.owed(3, 'standard')], array[0, 46666]::bigint[],
  'the spend repaid the special line whole and MX$133.34 of the standard one');
select is(pg_temp.refund('c30', 20000), 'applied:refunded:26666:0', 'the Small is refunded in full');
select is(array[pg_temp.owed(3, 'special'), pg_temp.owed(3, 'standard'), pg_temp.total_out(3)], array[0, 20000, 20000]::bigint[],
  'its special line is owed nothing, so nothing is taken from it: the reversal repays the oldest line that is owed');
select is(
  (select count(*) from public.place_credit_lines l
    where l.place_id in (pg_temp.place(1), pg_temp.place(2), pg_temp.place(3))
      and (select coalesce(sum(k.amount_cents), 0) from public.wallet_entry_lines k where k.line_id = l.id) < 0),
  0::bigint, 'no line of any place here is below zero');
select is(pg_temp.adv('REF-7718-K'), 'selling:0:60000', 'and the advance has its credit back');
-- A standard refund never frees Special capacity.
select is(array[pg_temp.small(3, 3, 'c32'), pg_temp.pay('c32'), pg_temp.owed(3, 'special')::text], array['ok', 'credited', '26666'], 'another Small, paid');
select is(pg_temp.refund('c31', 60000), 'applied:needs_review:20000:40000', 'the standard purchase is refunded: the MX$200 guest 2 still holds is reversed, the spent MX$400 is uncovered');
select is(array[pg_temp.owed(3, 'special'), pg_temp.owed(3, 'standard')], array[26666, 0]::bigint[],
  'a standard reversal repays standard lines only: the special line, though the older one, keeps what it is owed');

-- ━━━ Mesita's share: owed by the place, or owed back to it ━━━━━━━━━━━━━━━━

-- The charge did not carry the share (the row is not marked application_fee).
select is(array[pg_temp.small(5, 1, 'c40'), pg_temp.pay('c40'), pg_temp.row_of('c40')], array['ok', 'credited', 'paid:0:18000:-:0:0'],
  'paid without the mark: the place owes Mesita the whole share, MX$180');
select is(array[pg_temp.refund('c40', 10000), pg_temp.row_of('c40')], array['applied:partly_refunded:13333:0', 'partly_refunded:13333:9000:-:9000:0'],
  'half is refunded: half the share is no longer owed');

-- The charge carried the share: the card step marks the row before Stripe says paid.
select is(pg_temp.small(6, 1, 'c41'), 'ok', 'guest 6 opens a Small');
update public.wallet_purchases set fee_collected = 'application_fee' where id = pg_temp.pid('c41');
select is(array[pg_temp.pay('c41'), pg_temp.row_of('c41')], array['credited', 'paid:0:-:-:0:0'], 'paid with the mark: Mesita has its share, nothing is owed either way');
select is(array[pg_temp.refund('c41', 10000), pg_temp.row_of('c41')], array['applied:partly_refunded:13333:0', 'partly_refunded:13333:-:9000:0:0'],
  'half is refunded: Mesita owes the place half its share back, MX$90. No code returns it');
select is(pg_temp.fee_event('c41', 'evt_7718_1', 4000),
  '{"ok": true, "outcome": "applied", "replay": false, "applied_cents": 4000, "share_return_owed_cents": 5000, "fee_refunded_cents": 4000}'::jsonb,
  'Stripe says MX$40 of the share came back: MX$50 is still owed');
select is(pg_temp.fee_event('c41', 'evt_7718_1', 4000),
  '{"ok": true, "outcome": "replayed", "replay": true, "applied_cents": 0, "share_return_owed_cents": 5000, "fee_refunded_cents": 4000}'::jsonb,
  'the same event again writes nothing');
select is(pg_temp.row_of('c41'), 'partly_refunded:13333:-:5000:4000:0', 'the row says the same');
-- The receiver records Stripe's number first (wallet_fee_returned), then calls here.
select is(public.wallet_fee_returned(pg_temp.pid('c41'), 6000) ->> 'outcome', 'recorded', 'Stripe''s cumulative MX$60, written by the fee recorder first');
select is(pg_temp.row_of('c41'), 'partly_refunded:13333:-:3000:6000:0', 'what is owed back is restated at once, before any event');
select is(pg_temp.fee_event('c41', 'evt_7718_2', 6000) - 'ok' - 'outcome' - 'replay',
  '{"applied_cents": 0, "share_return_owed_cents": 3000, "fee_refunded_cents": 6000}'::jsonb,
  'the event that follows finds it cleared already, and clears nothing twice');
select is(public.special_share_return_settle(pg_temp.pid('c41'), '  SPEI-7718  ', pg_temp.admin()) - 'purchase_id' - 'place_id',
  '{"ok": true, "settled_cents": 3000, "share_return_owed_cents": 0}'::jsonb, 'an admin settles the MX$30 left by hand');
select is(
  (select array[share_return_owed_cents::text, share_return_settled_cents::text, share_return_reference, (share_return_settled_at is not null)::text]
     from public.wallet_purchases where id = pg_temp.pid('c41')),
  array['0', '3000', 'SPEI-7718', 'true'], 'the row keeps the amount, the reference and the time');
select is(public.special_share_return_settle(pg_temp.pid('c41'), 'SPEI-7718-2', pg_temp.admin()) ->> 'code', 'nothing_owed', 'a second settlement has nothing to settle');
select is(array[pg_temp.refund('c41', 20000), pg_temp.row_of('c41')], array['applied:refunded:13333:0', 'refunded:26666:-:9000:6000:3000'],
  'the rest is refunded: the whole share is owed back, less the MX$60 Stripe returned and the MX$30 settled');
select is(pg_temp.fee_event('c41', 'evt_7718_3', 99999999) - 'ok' - 'outcome' - 'replay',
  '{"applied_cents": 9000, "share_return_owed_cents": 0, "fee_refunded_cents": 18000}'::jsonb,
  'an event that states more than the share is capped at the share, and clears no more than is owed');
select is(
  (select count(*) || ':' || sum(applied_cents) from public.special_share_events where purchase_id = pg_temp.pid('c41')),
  '3:13000', 'three events were applied, once each');
select is(
  (select count(*) from public.admin_operator_events
    where source = 'admin-special-share-settle' and detail ->> 'purchase_id' = pg_temp.pid('c41')::text
      and detail::text not like '%SPEI%'),
  1::bigint, 'the settlement wrote one audit row, without the reference');
select is(
  array[pg_temp.fee_event('c31', 'evt_7718_4', 100) ->> 'outcome', public.special_fee_refunded_apply(pg_temp.id('ffff'), 'evt_7718_5', 100) ->> 'code',
        pg_temp.fee_event('c41', '  ', 100) ->> 'code', public.special_share_return_settle(pg_temp.pid('c31'), 'X', pg_temp.admin()) ->> 'code',
        public.special_share_return_settle(pg_temp.pid('c41'), ' ', pg_temp.admin()) ->> 'code'],
  array['not_special', 'not_found', 'bad_request', 'not_special', 'reference_required'],
  'a purchase that is not Special, no purchase, no event id and no reference are each answered, never raised');

-- The admin's door sends the amount the admin confirmed; the calls above, with
-- three arguments, settle what is owed.
select is(pg_temp.small(8, 1, 'c42'), 'ok', 'guest 8 opens a Small');
update public.wallet_purchases set fee_collected = 'application_fee' where id = pg_temp.pid('c42');
select is(array[pg_temp.pay('c42'), pg_temp.refund('c42', 10000), pg_temp.row_of('c42')],
  array['credited', 'applied:partly_refunded:13333:0', 'partly_refunded:13333:-:9000:0:0'], 'paid with the mark, then half refunded: Mesita owes the place MX$90');
select is(public.special_share_return_settle(pg_temp.pid('c42'), 'SPEI-7725', pg_temp.admin(), 5000),
  '{"ok": false, "code": "amount_changed", "share_return_owed_cents": 9000}'::jsonb, 'an admin who confirmed MX$50 is refused, with what is owed now');
select is(
  (select array[pg_temp.row_of('c42'), coalesce(share_return_reference, '-'), coalesce(share_return_settled_at::text, '-'),
                (select count(*) from public.admin_operator_events
                  where source = 'admin-special-share-settle' and detail ->> 'purchase_id' = pg_temp.pid('c42')::text)::text]
     from public.wallet_purchases where id = pg_temp.pid('c42')),
  array['partly_refunded:13333:-:9000:0:0', '-', '-', '0'], 'and nothing was written: the row is as it was, with no audit row');
select is(public.special_share_return_settle(pg_temp.pid('c42'), 'SPEI-7725', pg_temp.admin(), 9000) - 'purchase_id' - 'place_id',
  '{"ok": true, "settled_cents": 9000, "share_return_owed_cents": 0}'::jsonb, 'the right amount is settled');
select is(pg_temp.row_of('c42'), 'partly_refunded:13333:-:0:0:9000', 'and the row holds it as settled');

-- ━━━ One link per entry and line ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Two special lines: MX$100 (the older) and MX$1,000. Guest 7's Small lands on
-- both; guest 8's lands on the second, and guest 8's spend repays the first.
-- The refund of guest 7 then takes from the second line twice: its own part,
-- then as the oldest line still owed.
select pg_temp.special_place(4, 0, 10000);
select pg_temp.line(pg_temp.place(4), 'special', 100000, interval '1 day');
select is(pg_temp.advance(4, 30000, 60000, 'REF-7718-L') ->> 'status', 'selling', 'a place with two special lines records an advance');
select is(array[pg_temp.small(7, 4, 'c50'), pg_temp.pay('c50'), pg_temp.small(8, 4, 'c51'), pg_temp.pay('c51')],
  array['ok', 'credited', 'ok', 'credited'], 'two guests buy a Small each');
select pg_temp.spend(8, 4, 10000);
select is(pg_temp.refund('c50', 20000), 'applied:refunded:26666:0', 'a reversal that meets the same line twice is applied, not refused');
select is(array[pg_temp.owed(4, 'special'), pg_temp.total_out(4)], array[16666, 16666]::bigint[], 'and the lines owe exactly what guest 8 still holds');

-- ━━━ Standard room never passes the standard limit ━━━━━━━━━━━━━━━━━━━━━━━━

-- The standard line is the older one: the spend repays it, then the standard
-- purchase it came from is refunded.
select pg_temp.special_place(5, 60000, 60000, true);
select pg_temp.advance(5, 30000, 60000, 'REF-7718-M');
select is(
  array[pg_temp.standard(7, 5, 'voucher_200', 20000, 'c60'), pg_temp.pay('c60'), pg_temp.small(7, 5, 'c61'), pg_temp.pay('c61')],
  array['ok', 'credited', 'ok', 'credited'], 'guest 7 buys a standard voucher and a Small');
select pg_temp.spend(7, 5, 20000);
select pg_temp.refund('c60', 20000);
select is(array[pg_temp.total_out(5), pg_temp.standard_out(5)], array[6666, 0]::bigint[], 'standard outstanding is floored at zero');
select is(pg_temp.standard(8, 5, 'voucher_1000', 60001, 'c62'), 'place_cap', 'one cent over the standard limit is refused');

select * from finish();
rollback;
