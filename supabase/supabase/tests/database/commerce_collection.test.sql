-- MESITA-7130 — an unpaid account in collection, its case file.
--
-- What a failure here would cost: a guest's name or balance in a file handed
-- to an agency; a debt sent to collection that was paid, or by nobody in
-- particular; a person who reads or pays a debt that is not theirs; a history
-- that can be rewritten.

begin;

create extension if not exists pgtap with schema public;

select plan(33);

create function pg_temp.id(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid; $$;
create function pg_temp.ana() returns uuid language sql immutable as $$ select pg_temp.id('a7130'); $$;
create function pg_temp.beto() returns uuid language sql immutable as $$ select pg_temp.id('b7130'); $$;
create function pg_temp.owner() returns uuid language sql immutable as $$ select pg_temp.id('c7130'); $$;
create function pg_temp.staff() returns uuid language sql immutable as $$ select pg_temp.id('d7130'); $$;
create function pg_temp.p(n integer) returns uuid language sql immutable as $$ select pg_temp.id(n || '7130'); $$;
create function pg_temp.hash(p text) returns text language sql immutable as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;

insert into auth.users (id, email, phone, phone_confirmed_at) values
  (pg_temp.ana(), 'guest-ana-7130@mesita.test', '525500071301', now()),
  (pg_temp.beto(), 'guest-beto-7130@mesita.test', '525500071302', now()),
  (pg_temp.owner(), 'owner-7130@mesita.test', null, null),
  (pg_temp.staff(), 'staff-7130@mesita.test', null, null);
insert into public.consumers (id, first_name)
select x, case x when pg_temp.ana() then 'Guestana' when pg_temp.beto() then 'Guestbeto' end
  from unnest(array[pg_temp.ana(), pg_temp.beto(), pg_temp.owner(), pg_temp.staff()]) x
  on conflict (id) do update set first_name = excluded.first_name;
insert into public.credit_account_terms (version, text, sha256, created_by)
values ('probe-7130', 'Probe text 7130.', pg_temp.hash('Probe text 7130.'), 'MESITA-7130');

-- A place whose owner signed, with a line that says its company.
create function pg_temp.open_place(n integer) returns void language plpgsql as $$
begin
  insert into public.places (id, slug, status, content_status, currency, name, business_status)
  values (pg_temp.p(n), 'mesita-7130-' || n, 'active', 'generating', 'MXN', 'Collection Probe ' || n, 'OPERATIONAL');
  insert into public.place_members (place_id, consumer_id, role, method) values (pg_temp.p(n), pg_temp.owner(), 'owner', 'review');
  insert into public.place_payment_accounts (place_id, stripe_account_id, livemode, charges_enabled) values (pg_temp.p(n), 'acct_test_7130_' || n, false, true);
  perform public.loyalty_cards_contract_resign(pg_temp.p(n), 'mxn', pg_temp.owner(), 'owner-7130@mesita.test', 'owner', 'probe-7130', pg_temp.hash('Probe text 7130.'), '203.0.113.7', 'probe/1.0');
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date, fx_source, local_cents,
                                         fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, signed_at, decided_at, questionnaire)
  values (pg_temp.p(n), false, gen_random_uuid(), 100000, 'mxn', 18, current_date, 'ecb', 1800000, 200, 1000, 500,
          'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'), 'approved', now() - interval '2 days', now() - interval '2 days',
          '[{"key":"legal_name","label":"x","value":"Comedor Probe SA de CV","display":"Comedor Probe SA de CV"},
            {"key":"tax_id","label":"x","value":"PRO010101AA1","display":"PRO010101AA1"},
            {"key":"monthly_sales","label":"x","value":"under_100k","display":"SecretSales"}]');
  update public.place_settings set voucher_200 = true, prepayments = true where place_id = pg_temp.p(n);
end $$;
-- A paid MX$200 voucher with its MX$20: MX$220 owed to its guest.
create function pg_temp.credit(p_id uuid, n integer, p_guest uuid) returns void language plpgsql as $$
begin
  insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, stripe_account_id, voucher, bonus_cents, application_fee_cents, stripe_checkout_session_id)
  values (p_id, p_guest, pg_temp.p(n), 20000, 'mxn', 'open', 'acct_test_7130_' || n, 'voucher_200', 2000, 0, 'cs_test_' || p_id);
  perform public.wallet_credit_purchase(p_id, 'pi_test_' || p_id, now() - interval '200 days', now() - interval '200 days');
end $$;
create function pg_temp.flag(p_on boolean) returns void language sql as $$
  update public.app_config set feature_flags = coalesce(feature_flags, '{}'::jsonb) || jsonb_build_object('commerce_terminate', p_on) where id = 1; $$;
create function pg_temp.account(n integer default 1) returns uuid language sql as $$
  select id from public.commerce_accounts where place_id = pg_temp.p(n) and number = 1; $$;
create function pg_temp.status(n integer default 1) returns text language sql as $$ select status from public.commerce_accounts where id = pg_temp.account(n); $$;
create function pg_temp.code(r jsonb) returns text language sql as $$ select coalesce(r ->> 'code', r ->> 'result', r ->> 'status', 'ok'); $$;
create function pg_temp.move(p_action text, p_agency text default 'Cobranza Probe', p_note text default 'A note') returns text language sql as $$
  select pg_temp.code(public.commerce_collection_move(pg_temp.p(1), pg_temp.account(), p_action, p_agency, p_note, pg_temp.staff())); $$;
create function pg_temp.notice(p_to text, p_how text default 'phone', p_on date default current_date, p_note text default 'Called twice') returns text language sql as $$
  select pg_temp.code(public.commerce_account_notice_add(pg_temp.p(1), pg_temp.account(), p_to, p_how, p_on, p_note, pg_temp.staff())); $$;
create function pg_temp.file() returns jsonb language sql as $$ select public.commerce_case_file(pg_temp.p(1), pg_temp.account(), pg_temp.staff()); $$;
create function pg_temp.says(p_id uuid, p_more jsonb) returns text language sql as $$
  select concat_ws('|', r ->> 'status', r ->> 'account_status') from (
    select public.commerce_debt_payment_sync(p.id, jsonb_build_object('session_id', 'cs_debt_7130', 'session', 'complete', 'paid', true,
      'amount_cents', p.total_cents, 'currency', 'mxn', 'livemode', false, 'payment_intent', 'pi_debt_7130', 'charge', 'ch_debt_7130', 'refunded_cents', 0,
      'dispute', null, 'balance', jsonb_build_object('available', true, 'available_on', '2027-02-10T00:00:00Z', 'currency', 'usd', 'amount_cents', 1324, 'fee_cents', 102, 'rate', 0.0555556)) || p_more) r
      from public.commerce_debt_payments p where p.id = p_id) x; $$;

-- ━━━ Access ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok((select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('public.commerce_collection_events'::regclass, 'public.commerce_account_notices'::regclass))
  and not exists (select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) v,
                                unnest(array['public.commerce_collection_events', 'public.commerce_account_notices']) t where has_table_privilege(r, t, v))
  and not exists (select 1 from unnest(array['INSERT', 'UPDATE', 'DELETE']) v,
                                unnest(array['public.commerce_collection_events', 'public.commerce_account_notices']) t where has_table_privilege('service_role', t, v)),
  'no client reads the history, and nothing writes it but its doors');
select is((select count(*)::int from pg_proc f
            where f.oid in ('public.commerce_case_file(uuid,uuid,uuid)'::regprocedure, 'public.commerce_collection_state(uuid,uuid)'::regprocedure,
                            'public.commerce_collection_move(uuid,uuid,text,text,text,uuid)'::regprocedure,
                            'public.commerce_account_notice_add(uuid,uuid,text,text,date,text,uuid)'::regprocedure)
              and (has_function_privilege('anon', f.oid, 'EXECUTE') or has_function_privilege('authenticated', f.oid, 'EXECUTE'))), 0,
  'and no client runs a door');

-- ━━━ An open account, then its end ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.open_place(1);
select pg_temp.open_place(2);
select pg_temp.credit(pg_temp.id('1c7130'), 1, pg_temp.ana());
select pg_temp.credit(pg_temp.id('2c7130'), 1, pg_temp.ana());
select pg_temp.credit(pg_temp.id('3c7130'), 1, pg_temp.beto());
select pg_temp.credit(pg_temp.id('4c7130'), 2, pg_temp.beto());
delete from public.fx_daily_rates where quote = 'MXN';
insert into public.fx_daily_rates (rate_date, base, quote, rate, source) values (current_date, 'USD', 'MXN', 18, 'ecb');
select pg_temp.flag(true);
select is(concat_ws('|', pg_temp.move('send'), pg_temp.notice('owner'), pg_temp.code(pg_temp.file())),
  'not_payment_due|not_ended|not_ended', 'an open account has no collection and no file');
select is(public.commerce_account_terminate(pg_temp.p(1), pg_temp.account(1), 66000, false, pg_temp.staff(), 'staff', 'Probe') ->> 'status', 'payment_due', 'the first place owes MX$660');
select is(public.commerce_account_terminate(pg_temp.p(2), pg_temp.account(2), 22000, false, pg_temp.staff(), 'staff', 'Probe') ->> 'status', 'payment_due', 'the second MX$220');
select is((select string_agg(x.sent_to || '|' || x.how, ',' order by x.sent_to) from public.commerce_account_notices x where x.commerce_account_id = pg_temp.account(1)),
  'owner|in_app', 'and the log holds what Mesita sent the owner');

-- ━━━ The flag ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.flag(false);
select is(concat_ws('|', pg_temp.move('send'), pg_temp.notice('owner'), pg_temp.code(pg_temp.file())),
  'not_available|not_available|not_available', 'the flag is off: nothing moves, nothing is read');
select pg_temp.flag(true);

-- ━━━ To collection, and back ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(concat_ws('|', pg_temp.move('send', ' '), pg_temp.move('send', 'Cobranza Probe', ' '), pg_temp.move('take_back'), pg_temp.move('settle')),
  'agency_required|note_required|not_in_collection|bad_request', 'who, why, and only from where it stands');
select is(pg_temp.status(), 'payment_due', 'every refusal left it where it was');
select is(pg_temp.move('send') || '|' || pg_temp.status(), 'in_collection|in_collection', 'sent');
select is(pg_temp.move('send'), 'not_payment_due', 'once');
select is(pg_temp.move('take_back', null, null), 'note_required', 'coming back needs a note too');
select is(pg_temp.move('take_back') || '|' || pg_temp.status(), 'payment_due|payment_due', 'taken back');
select is(pg_temp.move('send'), 'in_collection', 'and sent again');
select is((select string_agg(e.kind || '|' || coalesce(e.agency, '-') || '|' || e.by_email, ',' order by e.created_at, e.ctid) from public.commerce_collection_events e),
  'sent|Cobranza Probe|staff-7130@mesita.test,taken_back|-|staff-7130@mesita.test,sent|Cobranza Probe|staff-7130@mesita.test', 'each one kept, with who');
select is(concat_ws('|', pg_temp.notice('guest'), pg_temp.notice('owner', 'in_app'), pg_temp.notice('owner', 'phone', current_date + 1), pg_temp.notice('owner', 'phone', current_date, ''), pg_temp.notice('guarantor', 'letter'), pg_temp.notice('owner', 'letter')),
  'bad_request|bad_request|bad_date|note_required|bad_request|ok', 'a notice by hand: to whom, how, when and a note');
select throws_ok($$update public.commerce_collection_events set note = 'x' where kind = 'sent'$$, '23514', null, 'the history is never edited');
select throws_ok($$delete from public.commerce_collection_events$$, '55000', null, 'nor deleted');
select throws_ok($$update public.commerce_account_notices set note = 'x'$$, '23514', null, 'nor the notices');
select throws_ok($$delete from public.commerce_account_notices$$, '55000', null, 'in any way');

-- ━━━ Paying from collection ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table paid as
  select (public.commerce_debt_payment_open(pg_temp.p(1), pg_temp.account(), 'owner', pg_temp.owner(), false, 0) -> 'payment' ->> 'id')::uuid as id;
select isnt((select id from paid), null, 'the owner pays while it is in collection');
select public.commerce_debt_payment_session(id, 'cs_debt_7130') from paid;
select is(pg_temp.says((select id from paid), '{"balance": {"available": false, "available_on": "2027-02-10T00:00:00Z", "currency": "usd", "amount_cents": 1324, "fee_cents": 102, "rate": 0.0555556}}'),
  'clearing|clearing', 'the account moves on');
select is(pg_temp.move('take_back'), 'not_in_collection', 'a paid debt is not moved');
select is(pg_temp.says((select id from paid), '{}'), 'settled|settled', 'and settles');
select is(pg_temp.says((select id from paid), '{"dispute": {"id": "dp_7130", "status": "open"}}'), 'disputed|payment_due', 'a dispute brings it back as payment due, never in collection');
select is(pg_temp.move('send'), 'in_collection', 'staff send it again');
select is(pg_temp.code(public.commerce_debt_transfer_record(pg_temp.p(1), pg_temp.account(), 66000, 'SECRETREF', 'SECRETNOTE', false, pg_temp.staff())),
  'settled', 'a transfer settles it from collection as well');

-- ━━━ The case file ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table made as select pg_temp.file() as f;
select is((select count(*)::int from made, unnest(array[
    pg_temp.ana()::text, pg_temp.beto()::text, 'Guestana', 'Guestbeto', 'guest-ana', 'guest-beto', '525500071301', '525500071302',
    '22000', '44000', pg_temp.id('1c7130')::text, 'cs_', 'pi_', 'ch_debt', 'acct_', 'dp_7130', 'SECRETREF', 'SECRETNOTE', 'SecretSales']) as secret where f::text like '%' || secret || '%'), 0,
  'no guest, no amount of one, no Stripe id, no bank reference, no other answer of the company');
select is((select concat_ws('|', f -> 'debt' ->> 'owed_cents', f -> 'debt' ->> 'guests', f -> 'debt' ->> 'bought_cents', f -> 'debt' ->> 'bonus_cents', f -> 'debt' ->> 'other_cents') from made),
  '66000|2|60000|6000|0', 'the debt, how it adds up, and how many guests');
select is((select concat_ws('|', f -> 'company' ->> 'legal_name', f -> 'company' ->> 'tax_id', f -> 'contract' ->> 'text', f -> 'contract' ->> 'text_sha256' = pg_temp.hash('Probe text 7130.'),
                            f -> 'contract' ->> 'ip', f ? 'guarantor') from made),
  'Comedor Probe SA de CV|PRO010101AA1|Probe text 7130.|t|203.0.113.7|f', 'the company, the text signed and its one signature');
select is((select concat_ws('|', jsonb_array_length(f -> 'notices'), jsonb_array_length(f -> 'payments'), jsonb_array_length(f -> 'collection'), (select string_agg(x ->> 'paid_by', '|' order by x ->> 'paid_by') from jsonb_array_elements(f -> 'payments') x)) from made),
  '2|2|4|owner|transfer', 'the notices, both payments and the whole history');
select is((select string_agg(e.by_id::text, ',') from public.commerce_collection_events e where e.kind = 'case_file'), pg_temp.staff()::text, 'and the download itself, with who');
select is(pg_temp.code(public.commerce_case_file(pg_temp.p(1), pg_temp.account(), null)), 'bad_request', 'nobody downloads it unnamed');

select * from finish();
rollback;
