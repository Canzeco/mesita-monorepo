-- MESITA-7712 — A capacity line has a kind, standard or special, and each kind
-- is requested, decided and put live on its own.
--
-- What a failure here would cost: Special capacity counted as balance limit,
-- so a place sells more of its own credit than Mesita approved; a decision
-- meant for one capacity landing on the other; a line changing kind after it
-- was approved; or a standard sale passing the place's limit.

begin;

create extension if not exists pgtap with schema public;

select plan(42);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000a7712', 'owner-7712@mesita.test');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a7712');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000017712', 'mesita-7712-kind', 'active', 'generating', 'MXN', 'Kind Probe');
insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled)
  values ('00000000-0000-4000-8000-000000017712', 'acct_test_7712', false, true);

-- A request as business-credit-line-request writes it. p_kind null names no
-- kind at all, as every caller did before kinds existed.
create function pg_temp.request(p_kind text, p_usd bigint, p_from bigint, p_signed_at timestamptz) returns uuid language plpgsql as $$
declare
  v_id uuid;
  v_terms text := case when p_kind = 'special' then 'special-2026-12' else 'balance-2026-12' end;
begin
  if p_kind is null then
    insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, raises_from_usd_cents, currency, fx_rate, fx_date,
                                           fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status,
                                           signed_by, signed_by_email, signed_at, request_ip, request_user_agent)
    values ('00000000-0000-4000-8000-000000017712', false, gen_random_uuid(), p_usd, p_from, 'mxn', 17, current_date, 'ecb', 1700000,
            500, 500, 500, v_terms, (select sha256 from public.credit_terms where version = v_terms), 'pending',
            '00000000-0000-4000-8000-0000000a7712', 'owner-7712@mesita.test', p_signed_at, '203.0.113.7', 'probe/1.0')
    returning id into v_id;
  else
    insert into public.place_credit_lines (place_id, livemode, kind, request_id, usd_cents, raises_from_usd_cents, currency, fx_rate, fx_date,
                                           fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status,
                                           signed_by, signed_by_email, signed_at, request_ip, request_user_agent)
    values ('00000000-0000-4000-8000-000000017712', false, p_kind, gen_random_uuid(), p_usd, p_from, 'mxn', 17, current_date, 'ecb', 1700000,
            500, 500, 500, v_terms, (select sha256 from public.credit_terms where version = v_terms), 'pending',
            '00000000-0000-4000-8000-0000000a7712', 'owner-7712@mesita.test', p_signed_at, '203.0.113.7', 'probe/1.0')
    returning id into v_id;
  end if;
  return v_id;
end $$;
-- A standard decision, the kind the door sends when its body names none.
create function pg_temp.decide(p_line uuid, p_action text, p_note text default null) returns jsonb language sql as $$
  select public.admin_decide_credit_line(p_line, p_action, p_note, '00000000-0000-4000-8000-0000000a7712', 'standard') $$;
-- The decision that names its kind.
create function pg_temp.decide_kind(p_line uuid, p_action text, p_kind text, p_note text default null) returns jsonb language sql as $$
  select public.admin_decide_credit_line(p_line, p_action, p_note, '00000000-0000-4000-8000-0000000a7712', p_kind) $$;
create function pg_temp.live(p_line uuid, p_local bigint, p_terms text) returns jsonb language sql as $$
  select public.place_credit_line_accept(p_line, '00000000-0000-4000-8000-000000017712', false, 18, current_date, 'ecb', p_local,
    p_terms, '00000000-0000-4000-8000-0000000a7712', 'owner-7712@mesita.test', '203.0.113.7', 'probe/1.0') $$;
create function pg_temp.standard() returns bigint language sql as $$
  select public.place_credit_limit('00000000-0000-4000-8000-000000017712', false) $$;
create function pg_temp.special() returns bigint language sql as $$
  select public.place_special_limit('00000000-0000-4000-8000-000000017712', false) $$;
create function pg_temp.line(p_line uuid) returns text[] language sql as $$
  select array[kind, status, (decided_at is not null)::text, (accepted_at is not null)::text]
    from public.place_credit_lines where id = p_line $$;
create function pg_temp.buy(p_request uuid, p_cents int) returns text language sql as $$
  select coalesce(public.wallet_open_purchase(
    jsonb_build_object('consumer_id', '00000000-0000-4000-8000-0000000a7712', 'place_id', '00000000-0000-4000-8000-000000017712',
      'amount_cents', p_cents, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_7712',
      'voucher', 'voucher_1000', 'bonus_cents', 0, 'application_fee_cents', 0,
      'request_id', p_request, 'pay_source', 'card'),
    '[]'::jsonb, null) ->> 'code', 'ok')
$$;

-- ━━━ Service role only, and the terms ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select bool_and(not has_function_privilege('anon', f, 'EXECUTE') and not has_function_privilege('authenticated', f, 'EXECUTE')
                   and has_function_privilege('service_role', f, 'EXECUTE'))
     from unnest(array[
       'public.place_credit_lines_live(uuid, boolean, text)',
       'public.place_special_limit(uuid, boolean)',
       'public.admin_decide_credit_line(uuid, text, text, uuid, text)',
       'public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text, text)',
       'public.admin_credit_lines(boolean, text)']) f),
  'only Edge Functions reach the forms that take a kind');
select ok((select count(*) = 1 from public.credit_terms where version = 'special-2026-12' and sha256 = encode(sha256(convert_to(text, 'UTF8')), 'hex')),
  'the Special capacity terms are stored with their own sha256');

-- ━━━ One request of each kind may wait ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table s1 as select pg_temp.request(null, 100000, 0, now() - interval '3 days') as id;
select is((select kind from public.place_credit_lines where id = (select id from s1)), 'standard', 'a request that names no kind is standard');
create temp table x1 as select pg_temp.request('special', 100000, 0, now() - interval '3 days') as id;
select is((select kind from public.place_credit_lines where id = (select id from x1)), 'special', 'a special request waits beside the standard one');
select is((select count(*) from public.place_credit_lines
            where place_id = '00000000-0000-4000-8000-000000017712' and status = 'pending'), 2::bigint, 'both are pending on the one Merchant account');
select throws_ok($$select pg_temp.request('standard', 100000, 0, now())$$, '23505', null, 'a second standard request is refused');
select throws_ok($$select pg_temp.request('special', 100000, 0, now())$$, '23505', null, 'and a second special one');
select throws_ok($$select pg_temp.request('wholesale', 100000, 0, now())$$, '23514', null, 'there is no third kind');

-- ━━━ A decision lands only on its own kind ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.decide((select id from x1), 'approve'), jsonb_build_object('ok', false, 'code', 'kind_mismatch', 'kind', 'special'),
  'a standard decision: the special line refuses it');
select is(pg_temp.decide_kind((select id from s1), 'approve', 'special'), jsonb_build_object('ok', false, 'code', 'kind_mismatch', 'kind', 'standard'),
  'a special decision is refused by the standard line');
select is(pg_temp.decide_kind((select id from s1), 'approve', 'both') ->> 'code', 'bad_request', 'an unknown kind decides nothing');
select is(pg_temp.decide_kind((select id from s1), 'approve', null) ->> 'code', 'bad_request', 'nor a null one');
select is(array[pg_temp.line((select id from s1)), pg_temp.line((select id from x1))],
  array[array['standard', 'pending', 'false', 'false'], array['special', 'pending', 'false', 'false']],
  'the refusals wrote nothing');

select is(pg_temp.decide_kind((select id from x1), 'approve', 'special') - 'line_id' - 'place_id',
  jsonb_build_object('ok', true, 'limit_before_cents', 0, 'limit_after_cents', 0), 'Mesita approves the special request');
select is(pg_temp.line((select id from s1)), array['standard', 'pending', 'false', 'false'], 'the standard request still waits, untouched');

-- ━━━ Live Special capacity is not balance limit ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.live((select id from x1), 1800000, 'special-2026-12') - 'line_id',
  jsonb_build_object('ok', true, 'replay', false, 'limit_before_cents', 0, 'limit_after_cents', 1800000),
  'the special line goes live, and answers its own limit');
select is(array[pg_temp.special(), pg_temp.standard()], array[1800000, 0]::bigint[], 'Special capacity is live; the balance limit is still zero');
select is(public.place_credit_limit_info('00000000-0000-4000-8000-000000017712', false) ->> 'limit_cents', '0',
  'the limit every sale reads ignores it');
select is((select count(*) from public.place_credit_lines_live('00000000-0000-4000-8000-000000017712', false)), 0::bigint,
  'no special line is among the lines of the balance limit');
select is((select count(*) from public.place_credit_line_chain('00000000-0000-4000-8000-000000017712', false)), 0::bigint,
  'nor in the chain a sale draws on');
select is(pg_temp.buy('00000000-0000-4000-8000-0000000b7712', 1000), 'place_cap', 'so it gives a standard sale no room');

select is(pg_temp.decide((select id from s1), 'reject', 'Not yet') ->> 'ok', 'true', 'the standard request is refused on its own');
select is(pg_temp.line((select id from x1)) || pg_temp.special()::text,
  array['special', 'approved', 'true', 'true', '1800000'], 'and the special line and its limit stay as they were');

-- ━━━ Each limit sums only its own live lines ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(public.admin_grant_credit_line('00000000-0000-4000-8000-000000017712', false, 1000, 'Pilot',
    '00000000-0000-4000-8000-0000000a7712', null, 'standard') - 'line_id',
  jsonb_build_object('ok', true, 'limit_before_cents', 0, 'limit_after_cents', 1000), 'a standard grant raises the balance limit alone');
select is(public.admin_grant_credit_line('00000000-0000-4000-8000-000000017712', false, 5000, 'Pilot',
    '00000000-0000-4000-8000-0000000a7712', null, 'special') - 'line_id',
  jsonb_build_object('ok', true, 'limit_before_cents', 1800000, 'limit_after_cents', 1805000), 'a special grant raises Special capacity alone');
select is(array[pg_temp.standard(), pg_temp.special()], array[1000, 1805000]::bigint[], 'neither limit counts the other''s lines');
select is(
  (select array_agg(l.kind || ' ' || l.terms_version || ' ' || (l.text_sha256 = t.sha256)::text order by l.kind)
     from public.place_credit_lines l
     join public.credit_terms t on t.version = l.terms_version
    where l.place_id = '00000000-0000-4000-8000-000000017712' and l.fx_source = 'manual'),
  array['special special-2026-12 true', 'standard legacy-2026-12 true'],
  'a granted line records the terms of its own kind, with their sha256');
select ok((select t.sha256 = encode(sha256(convert_to(t.text, 'UTF8')), 'hex') and l.text_sha256 = t.sha256
             from public.place_credit_lines l join public.credit_terms t on t.version = 'special-2026-12'
            where l.place_id = '00000000-0000-4000-8000-000000017712' and l.fx_source = 'manual' and l.kind = 'special'),
  'the special grant holds the hash of the Special capacity terms');
create temp table x2 as select pg_temp.request('special', 1000000, 100000, now() - interval '1 day') as id;
select pg_temp.decide_kind((select id from x2), 'approve', 'special');
select is(pg_temp.special(), 1805000::bigint, 'an approved special line that is not live yet counts for nothing');
select is(public.place_special_limit('00000000-0000-4000-8000-00000000ffff', false), null, 'no place, no Special capacity');
select is(public.admin_grant_credit_line('00000000-0000-4000-8000-000000017712', false, 5000, 'Pilot',
    '00000000-0000-4000-8000-0000000a7712', null, 'both') ->> 'code', 'bad_request', 'a grant of an unknown kind writes nothing');

-- ━━━ A line never changes kind ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok($$update public.place_credit_lines set kind = 'standard' where id = (select id from x1)$$, '23514', null,
  'a special line never becomes standard');
select throws_ok($$update public.place_credit_lines set kind = 'special' where id = (select id from s1)$$, '23514', null,
  'nor a standard one special');
select throws_ok($$update public.place_credit_lines set kind = 'standard' where id = (select id from x2)$$, '23514', null,
  'not even while it waits to go live');

-- ━━━ A live special line does not raise the standard cap ━━━━━━━━━━━━━━━━━━━

-- The balance limit is 10.00 and Special capacity 18,050.00. A standard sale
-- is held by the balance limit alone, whatever Special capacity is live.
select is(pg_temp.buy('00000000-0000-4000-8000-0000000c7712', 1001), 'place_cap', 'one cent over the balance limit is refused');
select is(pg_temp.buy('00000000-0000-4000-8000-0000000d7712', 1000), 'ok', 'exactly the balance limit passes');

-- ━━━ A purchase says where it was started (MESITA-8078) ━━━━━━━━━━━━━━━━━━━━━

-- A lead that names no channel is the phone's: null. Failed here, so the
-- balance limit has room again for the web basket below.
select is((select channel from public.wallet_purchases where request_id = '00000000-0000-4000-8000-0000000d7712'), null,
  'a purchase that names no channel is the phone''s');
update public.wallet_purchases set status = 'failed' where request_id = '00000000-0000-4000-8000-0000000d7712';
select is(
  public.wallet_open_purchase(
    jsonb_build_object('consumer_id', '00000000-0000-4000-8000-0000000a7712', 'place_id', '00000000-0000-4000-8000-000000017712',
      'amount_cents', 600, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_7712',
      'voucher', 'voucher_1000', 'bonus_cents', 0, 'application_fee_cents', 0,
      'request_id', '00000000-0000-4000-8000-0000000e7712', 'pay_source', 'express', 'channel', 'web'),
    jsonb_build_array(jsonb_build_object('consumer_id', '00000000-0000-4000-8000-0000000a7712',
      'amount_cents', 400, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_7712',
      'voucher', 'voucher_1000', 'bonus_cents', 0, 'application_fee_cents', 0, 'pay_source', 'express')),
    null) ->> 'ok',
  'true', 'a web basket opens');
select is(
  (select array_agg(p.channel order by p.amount_cents)
     from public.wallet_purchases p
     join public.wallet_purchases l on l.request_id = '00000000-0000-4000-8000-0000000e7712'
    where p.id = l.id or p.basket_lead_id = l.id),
  array['web', 'web'], 'its lead and its follower both say web');
select throws_ok(
  $$update public.wallet_purchases set channel = 'kiosk' where request_id = '00000000-0000-4000-8000-0000000e7712'$$,
  '23514', null, 'a channel that is not a known one is refused');

-- ━━━ Admin reads one kind at a time ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select array_agg(distinct l ->> 'kind') from jsonb_array_elements(public.admin_credit_lines(false) -> 'lines') l
    where l ->> 'place_id' = '00000000-0000-4000-8000-000000017712'),
  array['standard'], 'the list that names no kind is the standard lines, each saying so');
select is(
  (select array[count(*)::text, min(l ->> 'kind'), max(l ->> 'kind'), min(l ->> 'limit_cents'), max(l ->> 'unlined_cents'),
                count(l ->> 'used_cents')::text]
     from jsonb_array_elements(public.admin_credit_lines(false, 'special') -> 'lines') l
    where l ->> 'place_id' = '00000000-0000-4000-8000-000000017712'),
  array['3', 'special', 'special', '1805000', '0', '0'],
  'the special list is the three special lines, with the Special capacity as their limit and no use');

select * from finish();
rollback;
