-- MESITA-7097, MESITA-7114: closing a place a guest reported. Closing hides it
-- and answers the reports; while a guest holds live-mode credit there the
-- place is never deleted, and reopening it needs nothing else.
begin;

create extension if not exists pgtap with schema public;

select plan(13);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a7097'), ('00000000-0000-4000-8000-0000000f7097');
insert into public.consumers (id, first_name) values ('00000000-0000-4000-8000-0000000a7097', 'Ana');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000017097', 'mesita-7097-p', 'active', 'ready', 'MXN', 'Closing Probe');
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, livemode,
                                     stripe_account_id, voucher, bonus_cents, application_fee_cents, paid_at)
values ('00000000-0000-4000-8000-0000001a7097', '00000000-0000-4000-8000-0000000a7097', '00000000-0000-4000-8000-000000017097',
        10000, 'mxn', 'paid', true, 'acct_7097', 'voucher_1000', 0, 0, now());
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode) values
  ('00000000-0000-4000-8000-0000000a7097', '00000000-0000-4000-8000-000000017097', 'voucher', 10000, 'mxn', '00000000-0000-4000-8000-0000001a7097', true);

select ok(not has_function_privilege('authenticated', 'public.admin_closures(boolean)', 'execute')
      and not has_table_privilege('authenticated', 'public.reports', 'select'), 'service role only');

insert into public.reports (category, sender, place_id, consumer_id) values
  ('place_closed', 'guest', '00000000-0000-4000-8000-000000017097', '00000000-0000-4000-8000-0000000a7097');
select throws_ok($$insert into public.reports (category, sender, place_id, consumer_id) values
  ('place_closed', 'guest', '00000000-0000-4000-8000-000000017097', '00000000-0000-4000-8000-0000000a7097')$$, '23505', null, 'one waiting report per guest and place');
select is((select (x ->> 'reports')::int from jsonb_array_elements(public.admin_closures(true) -> 'check') x
            where x ->> 'place_id' = '00000000-0000-4000-8000-000000017097'), 1, 'a reported place is listed to check');
select is(public.place_archive('00000000-0000-4000-8000-000000017097') ->> 'code', 'credit_owed', 'a place whose guests hold credit is not deleted');

select is(public.admin_close_place('00000000-0000-4000-8000-000000017097', '00000000-0000-4000-8000-0000000f7097', 'Shut') ->> 'ok', 'true', 'closes');
select is((select status::text from public.places where id = '00000000-0000-4000-8000-000000017097'), 'paused', 'closing hides the place');
update public.places set status = 'active' where id = '00000000-0000-4000-8000-000000017097';
select is((select status::text from public.places where id = '00000000-0000-4000-8000-000000017097'), 'paused', 'a closed place cannot be made active');
select is((select resolution from public.reports where place_id = '00000000-0000-4000-8000-000000017097'), 'closed', 'closing answers the reports');
select is((select (x ->> 'owed_cents')::int from jsonb_array_elements(public.admin_closures(true) -> 'closed') x
            where x ->> 'place_id' = '00000000-0000-4000-8000-000000017097'), 10000, 'the closed list says what its guests hold');
select is(public.place_archive('00000000-0000-4000-8000-000000017097') ->> 'code', 'credit_owed', 'closed or not, it is not deleted');

select is(public.admin_reopen_place('00000000-0000-4000-8000-000000017097', '00000000-0000-4000-8000-0000000f7097', 'Back') ->> 'ok', 'true', 'reopens');

select hasnt_table('public', 'place_refunds', 'no refund ticket');
select hasnt_table('public', 'wallet_refund_attempts', 'no staff refund');

select * from finish();
rollback;
