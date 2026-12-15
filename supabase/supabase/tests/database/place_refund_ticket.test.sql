-- MESITA-7097 — the refund ticket of a closed place. Opening counts whoever
-- holds the credit (gifted, bonus and pending included; an unclaimed link is
-- its sender's), takes it off the ledger, and cancelling puts it back. No
-- guest is paid before the place, nobody is paid twice, and a place with
-- credit or a live ticket is neither reopened nor deleted.
--
-- Place P (MXN, live mode). A paid MX$100 and holds MX$120 (MX$20 pending),
-- gave C MX$30 and has MX$10 in an unclaimed link: A 80, C 30, link 10.

begin;

create extension if not exists pgtap with schema public;

select plan(29);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a7097'), ('00000000-0000-4000-8000-0000000c7097'), ('00000000-0000-4000-8000-0000000f7097');
insert into public.consumers (id, first_name) values
  ('00000000-0000-4000-8000-0000000a7097', 'Ana'), ('00000000-0000-4000-8000-0000000c7097', 'Caro');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000017097', 'mesita-7097-p', 'active', 'ready', 'MXN', 'Refund Probe');
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, livemode,
                                     stripe_account_id, voucher, bonus_cents, application_fee_cents, paid_at)
values ('00000000-0000-4000-8000-0000001a7097', '00000000-0000-4000-8000-0000000a7097', '00000000-0000-4000-8000-000000017097',
        10000, 'mxn', 'paid', true, 'acct_7097', 'voucher_1000', 2000, 0, now());
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at) values
  ('00000000-0000-4000-8000-0000000a7097', '00000000-0000-4000-8000-000000017097', 'voucher', 10000, 'mxn', '00000000-0000-4000-8000-0000001a7097', true, now() - interval '1 hour'),
  ('00000000-0000-4000-8000-0000000a7097', '00000000-0000-4000-8000-000000017097', 'bonus', 2000, 'mxn', '00000000-0000-4000-8000-0000001a7097', true, now() + interval '2 hours');
insert into public.wallet_gifts (id, sender_id, recipient_id, place_id, amount_cents, currency, livemode, token_hash, request_id, status, claimed_at) values
  ('00000000-0000-4000-8000-0000000e7097', '00000000-0000-4000-8000-0000000a7097', '00000000-0000-4000-8000-0000000c7097',
   '00000000-0000-4000-8000-000000017097', 3000, 'mxn', true, repeat('7', 64), gen_random_uuid(), 'claimed', now());
insert into public.wallet_gifts (id, sender_id, place_id, amount_cents, currency, livemode, token_hash, request_id) values
  ('00000000-0000-4000-8000-0000001e7097', '00000000-0000-4000-8000-0000000a7097',
   '00000000-0000-4000-8000-000000017097', 1000, 'mxn', true, repeat('8', 64), gen_random_uuid());
insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, gift_id, livemode) values
  ('00000000-0000-4000-8000-0000000a7097', '00000000-0000-4000-8000-000000017097', 'gift_out', -3000, 'mxn', '00000000-0000-4000-8000-0000000e7097', true),
  ('00000000-0000-4000-8000-0000000c7097', '00000000-0000-4000-8000-000000017097', 'gift_in', 3000, 'mxn', '00000000-0000-4000-8000-0000000e7097', true),
  ('00000000-0000-4000-8000-0000000a7097', '00000000-0000-4000-8000-000000017097', 'gift_out', -1000, 'mxn', '00000000-0000-4000-8000-0000001e7097', true);

create function pg_temp.open_ticket() returns jsonb language sql as $$
  select public.admin_place_refund_open('00000000-0000-4000-8000-000000017097', true, '00000000-0000-4000-8000-0000000f7097', null) $$;
create function pg_temp.move(p_action text, p_guest text default null, p_text text default 'SPEI 1') returns jsonb language sql as $$
  select public.admin_place_refund_update(
    (select id from public.place_refunds where place_id = '00000000-0000-4000-8000-000000017097' order by (status in ('open','funded')) desc, ctid desc limit 1),
    p_action, '00000000-0000-4000-8000-0000000f7097',
    (select g.id from public.place_refund_guests g join public.place_refunds f on f.id = g.refund_id join public.consumers c on c.id = g.consumer_id
      where f.status in ('open', 'funded') and c.first_name = p_guest), p_text) $$;
create function pg_temp.ledger(p_guest text) returns bigint language sql as $$
  select coalesce(sum(e.amount_cents), 0)::bigint from public.wallet_entries e join public.consumers c on c.id = e.consumer_id
   where e.place_id = '00000000-0000-4000-8000-000000017097' and c.first_name = p_guest $$;

select ok(not has_function_privilege('authenticated', 'public.admin_place_refund_open(uuid, boolean, uuid, text)', 'execute')
      and not has_function_privilege('anon', 'public.admin_place_refund_update(uuid, text, uuid, uuid, text)', 'execute')
      and not has_function_privilege('authenticated', 'public.admin_closures(boolean)', 'execute')
      and not has_table_privilege('authenticated', 'public.place_refund_guests', 'select'),
  'service role only');

-- Reports and closing
insert into public.place_closed_reports (place_id, consumer_id) values
  ('00000000-0000-4000-8000-000000017097', '00000000-0000-4000-8000-0000000c7097');
select throws_ok($$insert into public.place_closed_reports (place_id, consumer_id) values
  ('00000000-0000-4000-8000-000000017097', '00000000-0000-4000-8000-0000000c7097')$$, '23505', null, 'one waiting report per guest and place');
select is((select (x ->> 'reports')::int from jsonb_array_elements(public.admin_closures(true) -> 'check') x
            where x ->> 'place_id' = '00000000-0000-4000-8000-000000017097'), 1, 'a reported place is listed to check');
select is(pg_temp.open_ticket() ->> 'code', 'place_open', 'no ticket at an open place');
select is(public.place_archive('00000000-0000-4000-8000-000000017097') ->> 'code', 'credit_owed', 'a place that owes guests is not deleted');

select is(public.admin_close_place('00000000-0000-4000-8000-000000017097', '00000000-0000-4000-8000-0000000f7097', 'Shut') ->> 'ok', 'true', 'closes');
select is((select status::text from public.places where id = '00000000-0000-4000-8000-000000017097'), 'paused', 'closing hides the place');
update public.places set status = 'active' where id = '00000000-0000-4000-8000-000000017097';
select is((select status::text from public.places where id = '00000000-0000-4000-8000-000000017097'), 'paused', 'a closed place cannot be made active');
select is((select resolution from public.place_closed_reports where place_id = '00000000-0000-4000-8000-000000017097'), 'closed', 'closing answers the reports');

-- Money still moving
insert into public.wallet_purchases (id, consumer_id, place_id, amount_cents, currency, status, livemode,
                                     stripe_account_id, voucher, bonus_cents, application_fee_cents)
values ('00000000-0000-4000-8000-0000002a7097', '00000000-0000-4000-8000-0000000c7097', '00000000-0000-4000-8000-000000017097',
        10000, 'mxn', 'opening', true, 'acct_7097', 'voucher_1000', 0, 0);
select is(pg_temp.open_ticket() ->> 'code', 'purchase_in_flight', 'refused while a purchase is being paid');
update public.wallet_purchases set status = 'expired' where id = '00000000-0000-4000-8000-0000002a7097';

-- Open
select is((pg_temp.open_ticket() ->> 'owed_cents')::bigint, 12000::bigint, 'received 100, issued 120: the place owes 120');
select is((select string_agg(c.first_name || ':' || g.amount_cents, ' ' order by c.first_name)
             from public.place_refund_guests g join public.consumers c on c.id = g.consumer_id),
  'Ana:9000 Caro:3000', 'the holder is paid, gifted or bought; the unclaimed link went back to its sender');
select is(pg_temp.ledger('Ana') + pg_temp.ledger('Caro'), 0::bigint, 'the credit is off the ledger');
select is((select row(available_cents, pending_cents)::text from public.wallet_balance('00000000-0000-4000-8000-0000000a7097', '00000000-0000-4000-8000-000000017097', 'mxn', true)),
  '(0,0)', 'both available and pending read zero');
select is(public.wallet_place_outstanding('00000000-0000-4000-8000-000000017097', 'mxn', true), 0, 'the place issues nothing any more');
select is(pg_temp.open_ticket() ->> 'code', 'already_open', 'one live ticket per place');
select is(public.admin_reopen_place('00000000-0000-4000-8000-000000017097', '00000000-0000-4000-8000-0000000f7097', 'Back') ->> 'code', 'refund_live', 'no reopening under a live ticket');
select is(public.place_archive('00000000-0000-4000-8000-000000017097') ->> 'code', 'refund_live', 'no deleting under a live ticket');
select is(pg_temp.move('guest_paid', 'Ana') ->> 'code', 'not_funded', 'no guest is paid before the place pays');

-- Cancel puts it back
select is(pg_temp.move('cancel', null, 'Counted too early') ->> 'status', 'cancelled', 'cancels while open');
select is(pg_temp.ledger('Ana')::text || ' ' || pg_temp.ledger('Caro')::text, '9000 3000', 'cancelling writes the credit back');
select is((select row(available_cents, pending_cents)::text from public.wallet_balance('00000000-0000-4000-8000-0000000a7097', '00000000-0000-4000-8000-000000017097', 'mxn', true)),
  '(7000,2000)', 'the pending part is pending again');

-- Pay
select is((pg_temp.open_ticket() ->> 'owed_cents')::bigint, 12000::bigint, 'a second ticket counts the same');
select is(pg_temp.move('place_paid', null, ' ') ->> 'code', 'reference_required', 'a transfer needs its reference');
select is(pg_temp.move('place_paid') ->> 'status', 'funded', 'the place paid');
select is(pg_temp.move('cancel', null, 'x') ->> 'code', 'not_open', 'no cancelling once the place paid');
select is(pg_temp.move('guest_paid', 'Ana') ->> 'status', 'funded', 'one guest paid');
select is(pg_temp.move('guest_paid', 'Ana') ->> 'code', 'already_paid', 'never twice');
select is(pg_temp.move('guest_paid', 'Caro') ->> 'status', 'completed', 'the last guest completes the ticket');

select * from finish();
rollback;
