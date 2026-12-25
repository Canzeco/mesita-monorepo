-- MESITA-7718 — An advance: what Mesita paid a place, and the credit it may
-- sell for it. Recording one, pausing, resuming and closing it, the special
-- line that cannot end under it, and the Commerce account that closes it.
--
-- What a failure here would cost: an advance recorded past the place's
-- Special capacity, so Mesita sells more of a place's credit than it approved;
-- the same payment recorded twice; a closed advance selling again; a special
-- line ended while credit under it is still for sale; a client role reading
-- what Mesita paid a place; or (MESITA-7767) an advance on file with no
-- payee, or with a payee that is not the place's own Stripe account.

begin;

create extension if not exists pgtap with schema public;

select plan(58);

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

select pg_temp.special_place(1, 1000000, 3000000);  -- balance limit MX$10,000, Special capacity MX$30,000
select pg_temp.special_place(2, 1000000, 0);        -- no special line
select pg_temp.special_place(3, 0, 0);              -- no line at all
select pg_temp.special_place(4, 0, 1000000);        -- the account that ends
select pg_temp.collect(true);

create function pg_temp.set_status(p_ref text, p_action text, p_reason text default null) returns jsonb language sql as $$
  select public.special_advance_set_status(pg_temp.adv_id(p_ref), p_action, p_reason, pg_temp.admin()); $$;
-- A special line in dollars on a place that sells in pesos. Answers ok, or
-- what refused the row.
create function pg_temp.usd_special_line(p_place uuid) returns text language plpgsql as $$
begin
  insert into public.place_credit_lines (place_id, livemode, kind, request_id, currency, fx_source, local_cents,
                                         fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status,
                                         signed_at, decided_at)
  values (p_place, false, 'special', gen_random_uuid(), 'usd', 'manual', 500000, 500, 500, 500,
          'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved',
          now() - interval '1 day', now() - interval '1 day');
  return 'ok';
exception when others then
  return sqlerrm;
end $$;
-- Staff end place n's Commerce account. Answers the refusal code, the
-- account's new status, or what was raised.
create function pg_temp.terminate(n int, p_expected bigint) returns text language plpgsql as $$
declare
  r jsonb;
begin
  r := public.commerce_account_terminate(
    pg_temp.place(n), (select id from public.commerce_accounts where place_id = pg_temp.place(n) and status = 'open'),
    p_expected, false, pg_temp.admin(), 'staff', 'Probe');
  return coalesce(r ->> 'code', r ->> 'status');
exception when others then
  return 'raised: ' || sqlerrm;
end $$;

-- ━━━ Service role only; the one test for "is this Special" ━━━━━━━━━━━━━━━━━━

select ok(
  (select bool_and(not has_function_privilege('anon', f, 'EXECUTE') and not has_function_privilege('authenticated', f, 'EXECUTE')
                   and has_function_privilege('service_role', f, 'EXECUTE'))
     from unnest(array[
       'public.special_advance_record(uuid, boolean, bigint, bigint, text, uuid, text)',
       'public.special_advance_set_status(uuid, text, text, uuid)',
       'public.special_advances_list(uuid, boolean)',
       'public.special_share_return_settle(uuid, text, uuid, bigint)',
       'public.special_fee_refunded_apply(uuid, text, bigint)',
       'public.place_special_left_batch(uuid[], boolean)',
       'public.place_standard_outstanding(uuid, text, boolean)',
       'public.wallet_open_purchase(jsonb, jsonb, bigint)']) f),
  'only Edge Functions reach the Special doors, and the buy door stays theirs');
select ok(
  (select bool_and(not has_table_privilege(r, t, 'SELECT') and not has_table_privilege(r, t, 'INSERT'))
     from unnest(array['anon', 'authenticated']) r, unnest(array['public.special_advances', 'public.special_share_events']) t)
  and (select bool_and(c.relrowsecurity) from pg_class c
        where c.oid in ('public.special_advances'::regclass, 'public.special_share_events'::regclass)),
  'no client role reads or writes an advance: row level security on, no grant');
select is(
  array[internal.voucher_is_special('special_small'), internal.voucher_is_special('special_big'),
        internal.voucher_is_special('voucher_200'), internal.voucher_is_special('bid'), internal.voucher_is_special(null)],
  array[true, true, false, false, false], 'special_small and special_big are Special; no other key is, nor no key');
select is(
  array[internal.special_voucher_credit('special_small', 'mxn'), internal.special_voucher_credit('special_big', 'MXN')],
  array[26666, 266660]::bigint[], 'a Special voucher is Small''s or Big''s price plus 33.33%, floored to the cent');
select is(
  array[public.place_special_limit(pg_temp.place(1), false), public.place_credit_limit(pg_temp.place(1), false)],
  array[3000000, 1000000]::bigint[], 'the fixture place has MX$30,000 of Special capacity beside its MX$10,000 balance limit');

-- ━━━ Recording an advance ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.advance(2, 100000, null, 'REF-7718-N') ->> 'code', 'no_special_line',
  'a place with no live special line takes no advance');
select is(pg_temp.advance(1, 1000000, null, 'REF-7718-A') - 'advance_id',
  jsonb_build_object('ok', true, 'place_id', pg_temp.place(1), 'livemode', false, 'paid_cents', 1000000,
                     'face_cents', 2000000, 'currency', 'mxn', 'status', 'selling',
                     'payee_stripe_account_id', 'acct_test_7718_1',
                     'limit_cents', 3000000, 'max_face_cents', 1000000),
  'MX$10,000 paid buys the right to sell MX$20,000 of credit: the face is twice the payment unless said');
select is(
  (select array[livemode::text, currency, status, sold_cents::text, created_by::text,
                (commerce_account_id = (select id from public.commerce_accounts
                                         where place_id = pg_temp.place(1) and status = 'open'))::text]
     from public.special_advances where paid_reference = 'REF-7718-A'),
  array['false', 'mxn', 'selling', '0', pg_temp.admin()::text, 'true'],
  'it is the open Commerce account''s, in the place''s currency, selling, with nothing sold');
select is(pg_temp.advance(1, 5000, null, '  REF-7718-A  '),
  jsonb_build_object('ok', false, 'code', 'duplicate_reference', 'advance_id', pg_temp.adv_id('REF-7718-A')),
  'the same payment reference is never recorded twice for a place');
select is(pg_temp.advance(1, 500000, 1000001, 'REF-7718-B'),
  jsonb_build_object('ok', false, 'code', 'special_limit_exceeded', 'limit_cents', 3000000, 'linked_owed_cents', 0,
                     'in_flight_cents', 0, 'open_face_cents', 2000000, 'requested_face_cents', 1000001,
                     'max_face_cents', 1000000, 'outstanding_cents', 0, 'total_limit_cents', 4000000),
  'one cent of face over the Special capacity left is refused, with the numbers');
select is(pg_temp.advance(1, 500000, 1000000, 'REF-7718-B') ->> 'ok', 'true', 'exactly the capacity left is recorded');
select is(
  array[pg_temp.advance(1, 0, null, 'REF-7718-X') ->> 'code', pg_temp.advance(1, 100, 99, 'REF-7718-X') ->> 'code',
        pg_temp.advance(1, 100, null, '   ') ->> 'code',
        public.special_advance_record(pg_temp.id('ffff'), false, 100, null, 'REF-7718-X', pg_temp.admin(), 'acct_test_7718_1') ->> 'code'],
  array['bad_amount', 'bad_amount', 'reference_required', 'not_found'],
  'no payment, a face under the payment, no reference and no place are each refused');
select is(pg_temp.usd_special_line(pg_temp.place(3)), 'ok', 'a special line in another currency is on file for a peso place');
select is(pg_temp.advance(3, 100000, null, 'REF-7718-U'),
  jsonb_build_object('ok', false, 'code', 'currency_mismatch', 'line_currency', 'usd', 'place_currency', 'mxn'),
  'the wrong currency is refused: an advance is in the currency its place sells in');
select is(
  (select count(*) from public.admin_operator_events
    where place_id = pg_temp.place(1) and source = 'admin-special-advance-record' and verb = 'create'),
  2::bigint, 'each advance recorded wrote one audit row; a refusal wrote none');
select is(
  (select count(*) from public.admin_operator_events
    where source like 'admin-special-%' and detail::text like '%REF-7718%'),
  0::bigint, 'no audit row carries a payment reference');

-- ━━━ Pause, resume, close, with purchases still being paid ━━━━━━━━━━━━━━━━━━

select is(array[pg_temp.small(1, 1, 'c01'), pg_temp.small(2, 1, 'c02'), pg_temp.adv('REF-7718-A')],
  array['ok', 'ok', 'selling:53332:1946668'], 'two guests each open a Small on the older advance');
select is(pg_temp.set_status('REF-7718-A', 'pause') - 'advance_id' - 'place_id',
  jsonb_build_object('ok', true, 'already', false, 'status', 'paused', 'remaining_face_cents', 1946668),
  'an admin pauses it; the two purchases being paid keep their credit');
select is(pg_temp.set_status('REF-7718-A', 'pause') ->> 'already', 'true', 'a second pause writes nothing');
select is(array[pg_temp.small(3, 1, 'c03'), pg_temp.adv('REF-7718-A'), pg_temp.adv('REF-7718-B')],
  array['ok', 'paused:53332:1946668', 'selling:26666:973334'], 'a paused advance sells nothing: the next Small comes out of the other one');
select pg_temp.ends('c01', 'failed');
select is(pg_temp.adv('REF-7718-A'), 'paused:26666:1973334', 'a payment that fails gives its credit back to a paused advance, which stays paused');
select is(pg_temp.set_status('REF-7718-A', 'resume') ->> 'status', 'selling', 'resumed, it sells again');
select is(
  array[pg_temp.set_status('REF-7718-A', 'resume') ->> 'code', pg_temp.set_status('REF-7718-A', 'close') ->> 'code',
        pg_temp.set_status('REF-7718-A', 'sell') ->> 'code'],
  array['not_paused', 'reason_required', 'bad_request'], 'resume needs a pause, close needs a reason, and there is no other action');
select is(pg_temp.set_status('REF-7718-A', 'close', 'Paid back') ->> 'status', 'closed', 'closed with a reason, while a purchase on it is still being paid');
select pg_temp.ends('c02', 'failed');
select is(
  array[pg_temp.adv('REF-7718-A'), (select given_back_cents::text from public.wallet_purchases where id = pg_temp.pid('c02'))],
  array['closed:26666:1973334', '0'], 'a closed advance takes no give-back, and nothing raises');
select is(
  array[pg_temp.set_status('REF-7718-A', 'close', 'Again') ->> 'already', pg_temp.set_status('REF-7718-A', 'resume') ->> 'code',
        pg_temp.set_status('REF-7718-A', 'pause') ->> 'code'],
  array['true', 'advance_closed', 'advance_closed'], 'closed is final: a second close writes nothing, and it never resumes');
select is(
  (select array[closed_reason, (closed_at is not null)::text, closed_by::text]
     from public.special_advances where paid_reference = 'REF-7718-A'),
  array['Paid back', 'true', pg_temp.admin()::text], 'the row keeps why, when and who');
select throws_like($$update public.special_advances set status = 'selling', closed_reason = null, closed_at = null where paid_reference = 'REF-7718-A'$$,
  '%a closed advance stays closed%', 'not even a direct write reopens it');
select throws_like($$update public.special_advances set face_cents = face_cents + 1 where paid_reference = 'REF-7718-B'$$,
  '%never change%', 'what was paid and what it bought never change');
select is(
  (select count(*) from public.admin_operator_events
    where place_id = pg_temp.place(1) and source = 'admin-special-advance-status'),
  3::bigint, 'the pause, the resume and the close each wrote one audit row');

-- ━━━ A special line ends only with no advance open ━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_like($$update public.place_credit_lines set ended_at = now(), end_note = 'x'
                      where place_id = pg_temp.place(1) and kind = 'special'$$,
  'special_advances_open%', 'ending the special line is refused while an advance is open');
select is(pg_temp.set_status('REF-7718-B', 'close', 'Line ends') ->> 'status', 'closed', 'the last open advance is closed');
select lives_ok($$update public.place_credit_lines set ended_at = now(), end_note = 'x'
                   where place_id = pg_temp.place(1) and kind = 'special'$$,
  'with every advance closed the special line ends');
select is(public.place_special_limit(pg_temp.place(1), false), 0::bigint, 'and the place has no Special capacity');
select is(pg_temp.buy(4, 1, 'special_small', 20000, 6666, 18000, 'c04') - 'ok',
  jsonb_build_object('code', 'special_unavailable', 'reason', 'no_special_capacity'),
  'so it sells no Special voucher: special_unavailable');

-- ━━━ Ending the Commerce account closes its advances first ━━━━━━━━━━━━━━━━━

update public.app_config set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"commerce_terminate": true}'::jsonb where id = 1;
select is(pg_temp.advance(4, 100000, 200000, 'REF-7718-T') ->> 'ok', 'true', 'the place that will end has an advance');
select is(array[pg_temp.small(5, 4, 'd01'), pg_temp.pay('d01'), pg_temp.small(6, 4, 'd02'), pg_temp.adv('REF-7718-T')],
  array['ok', 'credited', 'ok', 'selling:53332:146668'], 'one Small is paid and one is still being paid');
select is(pg_temp.terminate(4, 26666), 'purchase_in_flight', 'the account does not end while a purchase is being paid');
select is(pg_temp.adv('REF-7718-T'), 'selling:53332:146668', 'and its advance is untouched');
select pg_temp.ends('d02', 'failed');
select is(pg_temp.terminate(4, 26666), 'payment_due', 'once nothing is in flight the account ends, owing the guest''s MX$266.66');
select is(
  (select status || ':' || closed_reason || ':' || sold_cents from public.special_advances where paid_reference = 'REF-7718-T'),
  'closed:commerce_account_terminated:26666', 'its advance closed with it; the face left is no longer Mesita''s to sell');
select is(
  (select count(*) from public.admin_operator_events
    where place_id = pg_temp.place(4) and source = 'commerce-account-terminate'
      and detail ->> 'special_advance_id' = pg_temp.adv_id('REF-7718-T')::text),
  1::bigint, 'the automatic close wrote its audit row');
select is(pg_temp.small(7, 4, 'd03'), 'special_unavailable', 'and the place sells no Special voucher any more');

-- ━━━ One payee: the place's own Stripe account (MESITA-7767) ━━━━━━━━━━━━━━━━

-- A row written straight into the table, as no door does. Answers ok, or the
-- SQLSTATE that refused it.
create function pg_temp.raw_advance(p_place uuid, p_payee text, p_ref text, p_livemode boolean default false) returns text language plpgsql as $$
begin
  insert into public.special_advances (place_id, livemode, paid_cents, face_cents, currency, paid_reference, payee_stripe_account_id)
  values (p_place, p_livemode, 100, 200, 'mxn', p_ref, p_payee);
  return 'ok';
exception when others then
  return sqlstate;
end $$;
create function pg_temp.record(n int, p_ref text, p_payee text) returns jsonb language sql as $$
  select public.special_advance_record(pg_temp.place(n), false, 100000, 200000, p_ref, pg_temp.admin(), p_payee); $$;
create function pg_temp.payee(p_ref text) returns text language sql as $$
  select payee_stripe_account_id || ':' || payee_owner_id from public.special_advances where paid_reference = p_ref; $$;

select pg_temp.special_place(5, 0, 1000000);  -- the place that changes hands
select pg_temp.special_place(6, 0, 1000000);  -- another place, another account
insert into public.places (id, slug, status, content_status, currency, name)
values (pg_temp.place(7), 'mesita-7718-7', 'active', 'generating', 'MXN', 'Special Probe 7');  -- no Stripe account
select pg_temp.line(pg_temp.place(7), 'special', 1000000, interval '3 days');

select is(
  (select array_agg(c.attname::text || ':' || c.attnotnull order by c.attname)
     from pg_attribute c
    where c.attrelid = 'public.special_advances'::regclass and c.attname in ('payee_stripe_account_id', 'payee_owner_id')),
  array['payee_owner_id:true', 'payee_stripe_account_id:true'], 'the payee and its owner are required columns');
select is(pg_temp.raw_advance(pg_temp.place(5), null, 'REF-7767-RAW0'), '23502',
  'an advance with no payee is refused by the table itself');
select is(
  array[pg_temp.raw_advance(pg_temp.place(5), 'acct_test_7718_6', 'REF-7767-RAW1'),
        pg_temp.raw_advance(pg_temp.place(5), 'acct_someone_else', 'REF-7767-RAW2'),
        pg_temp.raw_advance(pg_temp.place(5), 'acct_test_7718_5', 'REF-7767-RAW3', true),
        pg_temp.raw_advance(pg_temp.place(7), 'acct_test_7718_5', 'REF-7767-RAW4'),
        pg_temp.raw_advance(pg_temp.place(5), 'bank transfer', 'REF-7767-RAW5')],
  array['23514', '23514', '23514', '23514', '23514'],
  'a direct write is refused for another place''s account, an unknown account, the place''s account in the other Stripe mode, a place with no account, and a payee that is no Stripe account');
select is((select count(*) from public.special_advances where paid_reference like 'REF-7767-RAW%'), 0::bigint,
  'none of those rows exists');

select is(
  array[public.special_advance_record(pg_temp.place(5), false, 100000, 200000, 'REF-7767-A', pg_temp.admin()) ->> 'code',
        pg_temp.record(5, 'REF-7767-A', null) ->> 'code', pg_temp.record(5, 'REF-7767-A', '   ') ->> 'code'],
  array['payee_required', 'payee_required', 'payee_required'],
  'the six-argument call of the function deployed before this one, and any call with no payee, is refused: payee_required');
select is(pg_temp.record(5, 'REF-7767-A', 'acct_test_7718_6'),
  jsonb_build_object('ok', false, 'code', 'payee_mismatch', 'payee_stripe_account_id', 'acct_test_7718_5'),
  'another place''s Stripe account is refused, and the answer names the place''s own');
select is(pg_temp.record(7, 'REF-7767-A', 'acct_test_7718_5') ->> 'code', 'no_payee_account',
  'a place with no Stripe account takes no advance');
select is((select count(*) from public.special_advances where paid_reference = 'REF-7767-A'), 0::bigint,
  'no refusal wrote a row');
select is(array[pg_temp.record(5, 'REF-7767-A', 'acct_test_7718_5') ->> 'ok', pg_temp.payee('REF-7767-A')],
  array['true', 'acct_test_7718_5:' || pg_temp.owner()], 'paid to the place''s own Stripe account, the advance stores it and the owner who holds it');
select is(
  (select detail ->> 'payee_stripe_account_id' from public.admin_operator_events
    where source = 'admin-special-advance-record' and detail ->> 'special_advance_id' = pg_temp.adv_id('REF-7767-A')::text),
  'acct_test_7718_5', 'the audit row names the payee');
select throws_like($$update public.special_advances set payee_stripe_account_id = 'acct_test_7718_6' where paid_reference = 'REF-7767-A'$$,
  '%never change%', 'the payee never changes');
select throws_like($$update public.special_advances set payee_owner_id = pg_temp.guest(8) where paid_reference = 'REF-7767-A'$$,
  '%never change%', 'nor the owner who was paid');

-- The place changes hands: guest 8 takes the owner's seat.
update public.place_members set revoked_at = now() where place_id = pg_temp.place(5) and role = 'owner';
insert into public.place_members (place_id, consumer_id, role, method) values (pg_temp.place(5), pg_temp.guest(8), 'owner', 'review');
select is(pg_temp.record(5, 'REF-7767-B', 'acct_test_7718_5') ->> 'code', 'payee_not_confirmed',
  'after the place changes hands no advance is recorded until its new owner confirms the Stripe account');
select is(pg_temp.raw_advance(pg_temp.place(5), 'acct_test_7718_5', 'REF-7767-RAW6'), '23514', 'not by a direct write either');
select public.place_payment_account_confirm(pg_temp.place(5), pg_temp.guest(8), false);
select is(
  array[pg_temp.record(5, 'REF-7767-B', 'acct_test_7718_5') ->> 'ok', pg_temp.payee('REF-7767-B'), pg_temp.payee('REF-7767-A')],
  array['true', 'acct_test_7718_5:' || pg_temp.guest(8), 'acct_test_7718_5:' || pg_temp.owner()],
  'once confirmed, the next advance is the new owner''s, and the one paid before stays the former owner''s');

select * from finish();
rollback;
