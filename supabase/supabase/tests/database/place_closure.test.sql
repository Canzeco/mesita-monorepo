-- MESITA-5579 — Mesita closes a place. admin_close_place stores who, when
-- and the note on the place and turns both of Mesita's switches off in the
-- same transaction, under the place's wallet_purchase_cap lock; a second
-- close changes nothing. admin_place_closure_statement answers what the
-- place owes at face value: the settled ledger plus open gifts, equal to
-- wallet_place_outstanding when nothing is in flight, the in-flight purchase
-- shown apart and never owed, and guest rows that sum to the amount owed.
--
-- Fixture place P (MXN, test mode). Guests: A holds 200.00 (one voucher) and
-- has a 70.00 purchase still being paid; B holds 50.00; C bought 30.00 and
-- sent a 10.00 gift that is still open (theirs until claimed); D bought
-- 15.00 that was reversed (zero: no row).

begin;

create extension if not exists pgtap with schema public;

select plan(24);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a5579'),
  ('00000000-0000-4000-8000-0000000b5579'),
  ('00000000-0000-4000-8000-0000000c5579'),
  ('00000000-0000-4000-8000-0000000d5579'),
  ('00000000-0000-4000-8000-0000000f5579');
insert into public.consumers (id, first_name, last_name) values
  ('00000000-0000-4000-8000-0000000a5579', 'Ana', 'Uno'),
  ('00000000-0000-4000-8000-0000000b5579', 'Beto', 'Dos'),
  ('00000000-0000-4000-8000-0000000c5579', 'Caro', 'Tres'),
  ('00000000-0000-4000-8000-0000000d5579', 'Dani', 'Cuatro');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015579', 'mesita-5579-close', 'active', 'generating', 'MXN', 'Closing Probe'),
  ('00000000-0000-4000-8000-000000025579', 'mesita-5579-open', 'active', 'generating', 'MXN', 'Open Probe'),
  ('00000000-0000-4000-8000-000000035579', 'mesita-5579-lock', 'active', 'generating', 'MXN', 'Lock Probe');

-- A settled credit: a paid purchase and its ledger entry.
create function pg_temp.credit(p_guest uuid, p_cents int) returns uuid language plpgsql as $$
declare v_purchase uuid;
begin
  insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                       stripe_account_id, voucher, bonus_cents, application_fee_cents, paid_at)
  values (p_guest, '00000000-0000-4000-8000-000000015579', p_cents, 'mxn', 'paid', false,
          'acct_test_5579', 'voucher_1000', 0, 0, now())
  returning id into v_purchase;
  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode)
  values (p_guest, '00000000-0000-4000-8000-000000015579', 'voucher', p_cents, 'mxn', v_purchase, false);
  return v_purchase;
end $$;

select pg_temp.credit('00000000-0000-4000-8000-0000000a5579', 20000);
select pg_temp.credit('00000000-0000-4000-8000-0000000b5579', 5000);
select pg_temp.credit('00000000-0000-4000-8000-0000000c5579', 3000);
-- D's credit, then reversed (refunded): a zero balance.
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, reason)
values ('00000000-0000-4000-8000-0000000d5579', '00000000-0000-4000-8000-000000015579', 'reversal', -1500, 'mxn',
        pg_temp.credit('00000000-0000-4000-8000-0000000d5579', 1500), false, 'refund');
-- C sends 10.00 that nobody has claimed yet.
insert into public.wallet_gifts (id, sender_id, place_id, amount_cents, currency, livemode, token_hash, request_id)
values ('00000000-0000-4000-8000-0000000e5579', '00000000-0000-4000-8000-0000000c5579',
        '00000000-0000-4000-8000-000000015579', 1000, 'mxn', false, repeat('5', 64), gen_random_uuid());
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, gift_id, livemode)
values ('00000000-0000-4000-8000-0000000c5579', '00000000-0000-4000-8000-000000015579', 'gift_out', -1000, 'mxn',
        '00000000-0000-4000-8000-0000000e5579', false);
-- Live-mode credit at the place: another universe, never on a test statement.
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, livemode,
                                     stripe_account_id, voucher, bonus_cents, application_fee_cents, paid_at)
values ('00000000-0000-4000-8000-0000001a5579', '00000000-0000-4000-8000-0000000b5579',
        '00000000-0000-4000-8000-000000015579', 9900, 'mxn', 'paid', true, 'acct_live_5579', 'voucher_1000', 0, 0, now());
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode)
values ('00000000-0000-4000-8000-0000000b5579', '00000000-0000-4000-8000-000000015579', 'voucher', 9900, 'mxn',
        '00000000-0000-4000-8000-0000001a5579', true);

create function pg_temp.statement() returns jsonb language sql as $$
  select public.admin_place_closure_statement('00000000-0000-4000-8000-000000015579', false)
$$;

-- True when this session holds a place's buy lock (a bigint advisory key
-- shows in pg_locks as its high and low 32 bits). Read on place L, which has
-- no ledger rows: a ledger insert takes the same lock (the entry trigger),
-- so P's is held from the fixtures on.
create function pg_temp.holds_place_lock(p_place uuid) returns boolean language sql as $$
  with k as (select hashtextextended('wallet_purchase_cap:' || p_place::text, 0) as key)
  select exists (
    select 1 from pg_locks l, k
     where l.pid = pg_backend_pid() and l.locktype = 'advisory' and l.granted and l.objsubid = 1
       and l.classid::bigint = ((k.key >> 32) & 4294967295)
       and l.objid::bigint = (k.key & 4294967295));
$$;

-- ━━━ Service role only; the columns stay EF-only ━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  has_function_privilege('service_role', 'public.admin_close_place(uuid, uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.admin_close_place(uuid, uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_close_place(uuid, uuid, text)', 'execute')
    and has_function_privilege('service_role', 'public.admin_place_closure_statement(uuid, boolean)', 'execute')
    and not has_function_privilege('anon', 'public.admin_place_closure_statement(uuid, boolean)', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_place_closure_statement(uuid, boolean)', 'execute'),
  'both functions are service role only');

select ok(
  not has_column_privilege('anon', 'public.places', 'closed_at', 'select')
    and not has_column_privilege('authenticated', 'public.places', 'closed_note', 'select')
    and not has_column_privilege('authenticated', 'public.places', 'closed_by', 'select'),
  'the closed columns are not readable by anon or authenticated');

select is((select count(*)::integer from public.places where closed_at is not null and id::text like '%5579'), 0,
  'every place reads open after the migration');

-- ━━━ The statement before closing ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is((pg_temp.statement() ->> 'owed_cents')::bigint, 28000::bigint,
  'owed: 200.00 + 50.00 + 30.00 (C''s 20.00 held and 10.00 open gift)');
select is((pg_temp.statement() ->> 'owed_cents')::bigint,
  public.wallet_place_outstanding('00000000-0000-4000-8000-000000015579', 'mxn', false)::bigint,
  'with nothing in flight, owed equals wallet_place_outstanding to the cent');
select is((pg_temp.statement() ->> 'in_flight_cents')::bigint, 0::bigint, 'nothing in flight');
select is(
  (select sum((g ->> 'balance_cents')::bigint) from jsonb_array_elements(pg_temp.statement() -> 'guests') g),
  28000::numeric, 'the guest rows sum to the amount owed');
select is(
  (select string_agg((g ->> 'first_name') || ':' || (g ->> 'balance_cents'), ' ' order by o)
     from jsonb_array_elements(pg_temp.statement() -> 'guests') with ordinality t(g, o)),
  'Ana:20000 Beto:5000 Caro:3000',
  'one row per guest holding credit, largest first; D''s zero balance has no row');
select is(
  (select g ->> 'open_gift_cents' from jsonb_array_elements(pg_temp.statement() -> 'guests') g
    where g ->> 'first_name' = 'Caro'),
  '1000', 'an open gift is its sender''s');
select is(pg_temp.statement() ->> 'closed_at', null::text, 'readable before closing: closed_at is null');

-- ━━━ An in-flight purchase is not owed ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                     stripe_account_id, voucher, bonus_cents, application_fee_cents)
values ('00000000-0000-4000-8000-0000000a5579', '00000000-0000-4000-8000-000000015579', 7000, 'mxn', 'opening', false,
        'acct_test_5579', 'voucher_1000', 0, 0);

select is((pg_temp.statement() ->> 'owed_cents')::bigint, 28000::bigint, 'the in-flight purchase is not in the amount owed');
select is((pg_temp.statement() ->> 'in_flight_cents')::bigint, 7000::bigint, 'it is shown apart as in flight');
select is((pg_temp.statement() ->> 'outstanding_cents')::bigint,
  public.wallet_place_outstanding('00000000-0000-4000-8000-000000015579', 'mxn', false)::bigint,
  'outstanding is wallet_place_outstanding: owed plus in flight');
select is(
  (select (g ->> 'balance_cents')::bigint from jsonb_array_elements(pg_temp.statement() -> 'guests') g
    where g ->> 'first_name' = 'Ana'),
  20000::bigint, 'A''s row holds only her settled credit');

-- ━━━ Close ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.admin_close_place('00000000-0000-4000-8000-000000015579', '00000000-0000-4000-8000-0000000f5579', '  ') ->> 'code',
  'note_required', 'a close without a note is refused');
select is(public.admin_close_place('00000000-0000-4000-8000-0000000ff579', '00000000-0000-4000-8000-0000000f5579', 'Gone') ->> 'code',
  'not_found', 'an unknown place is not_found');
select is(pg_temp.holds_place_lock('00000000-0000-4000-8000-000000035579'), false, 'no lock on place L before its close');

select is(public.admin_close_place('00000000-0000-4000-8000-000000015579', '00000000-0000-4000-8000-0000000f5579',
                                   ' The owners shut the restaurant ') ->> 'ok',
  'true', 'the place is closed');

select is(
  (public.admin_close_place('00000000-0000-4000-8000-000000035579', '00000000-0000-4000-8000-0000000f5579', 'Lock probe') ->> 'ok') = 'true'
    and pg_temp.holds_place_lock('00000000-0000-4000-8000-000000035579'),
  true,
  'closing L took the place''s the place''s wallet_purchase_cap lock, the one a voucher buy and a bill payment take, held to commit');

select ok(
  (select closed_at = now() and closed_by = '00000000-0000-4000-8000-0000000f5579' and closed_note = 'The owners shut the restaurant'
     from public.places where id = '00000000-0000-4000-8000-000000015579'),
  'who, when and the note are stored on the place');

select ok(
  (select admin_vouchers_off and admin_pay_off and admin_offers_by = '00000000-0000-4000-8000-0000000f5579'
          and admin_offers_at = now() and admin_offers_note = 'The owners shut the restaurant'
     from public.place_settings where place_id = '00000000-0000-4000-8000-000000015579'),
  'both of Mesita''s switches are off in the same transaction, with the admin-place-offers-set stamp');

select is(
  (select public.place_commerce_points(
            not coalesce(s.admin_pay_off, false) and coalesce(s.cash_payments, true),
            coalesce(s.prepayments, false) and not coalesce(s.admin_vouchers_off, false) and coalesce(s.voucher_200, false),
            coalesce(s.prepayments, false) and not coalesce(s.admin_vouchers_off, false) and coalesce(s.voucher_5000, false),
            false)
     from public.place_settings s where s.place_id = '00000000-0000-4000-8000-000000015579'),
  0, 'no voucher sells and no bill is paid at the closed place, whatever the owner''s switches (the lanes read Mesita''s switches before counting commerce points)');

select is(public.admin_close_place('00000000-0000-4000-8000-000000015579', '00000000-0000-4000-8000-0000000a5579', 'Again') ->> 'code',
  'already_closed', 'a second close is refused');
select ok(
  (select closed_by = '00000000-0000-4000-8000-0000000f5579' and closed_note = 'The owners shut the restaurant'
     from public.places where id = '00000000-0000-4000-8000-000000015579')
  and (pg_temp.statement() ->> 'closed_note') = 'The owners shut the restaurant'
  and (select closed_at is null from public.places where id = '00000000-0000-4000-8000-000000025579'),
  'and changes nothing; the statement carries the stamp; another place stays open');

select * from finish();
rollback;
