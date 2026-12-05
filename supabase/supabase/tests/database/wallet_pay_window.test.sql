-- MESITA-5659 — the capacity hold lasts as long as the purchase's own pay
-- window. wallet_open_purchase writes the window the buy opened with
-- (money_config.guest_pay_window_minutes, sent on the lead) on the lead and
-- every follower; wallet_place_outstanding counts a purchase still being paid
-- for that window plus 20 minutes (a row with none stored: ten plus 20, the
-- fixed 30 minutes it had before). So no value the admin console can save
-- (5 to 120) lets a hold lapse while its payment can still succeed: with one
-- slot left and guest A's purchase 100 minutes into a 120-minute window,
-- guest B is still refused. The two-sessions-at-once race itself is
-- wallet_purchase_race.test.sql (MESITA-5552), unchanged.

begin;

create extension if not exists pgtap with schema public;

select plan(16);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5659'), ('00000000-0000-4000-8000-0000000b5659');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5659'), ('00000000-0000-4000-8000-0000000b5659');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015659', 'mesita-5659-window', 'active', 'ready', 'MXN', 'One Slot, Long Window');
-- The limit is exactly one Big (price 10,000 + bonus 5,000 MXN): one slot.
insert into public.place_credit_lines (place_id, livemode, request_id, currency, fx_source, local_cents,
                                       fee_min_bps, fee_max_bps, fee_bps, terms_version, text_sha256, status, decided_at)
values ('00000000-0000-4000-8000-000000015659', false, gen_random_uuid(), 'MXN', 'manual', 1500000, 500, 500, 500,
        'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'), 'approved', now());

-- One guest's Big at the place; p_window is what the Edge Function sends
-- (null = it sends no key).
create function pg_temp.buy(p_guest uuid, p_request uuid, p_window jsonb) returns jsonb language sql as $$
  select public.wallet_open_purchase(
    jsonb_build_object('consumer_id', p_guest, 'place_id', '00000000-0000-4000-8000-000000015659',
      'amount_cents', 1000000, 'currency', 'mxn', 'livemode', false, 'stripe_account_id', 'acct_test_5659',
      'voucher', 'voucher_5000', 'bonus_cents', 500000, 'application_fee_cents', 50000,
      'request_id', p_request, 'pay_source', 'card')
    || case when p_window is null then '{}'::jsonb else jsonb_build_object('pay_window_minutes', p_window) end,
    '[]'::jsonb, null);
$$;

create function pg_temp.outstanding() returns integer language sql as $$
  select public.wallet_place_outstanding('00000000-0000-4000-8000-000000015659', 'MXN', false);
$$;

-- Moves every in-flight purchase of the place back in time.
create function pg_temp.age(p_minutes integer) returns void language sql as $$
  update public.wallet_purchases set created_at = now() - make_interval(mins => p_minutes)
   where place_id = '00000000-0000-4000-8000-000000015659' and status in ('opening', 'open');
$$;

-- Ends every in-flight purchase of the place (the settle's release).
create function pg_temp.release() returns void language sql as $$
  update public.wallet_purchases set status = 'failed', stripe_error = 'pi_canceled', updated_at = now()
   where place_id = '00000000-0000-4000-8000-000000015659' and status in ('opening', 'open');
$$;

select has_column('public', 'wallet_purchases', 'pay_window_minutes', 'a purchase keeps the window it opened with');

-- ━━━ The window is written once, at the open ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  pg_temp.buy('00000000-0000-4000-8000-0000000a5659', '00000000-0000-4000-8000-0000000c5659', '120'::jsonb) ->> 'ok',
  'true', 'guest A takes the last slot, under a saved pay window of 120 minutes');
select is(
  (select pay_window_minutes::integer from public.wallet_purchases
    where request_id = '00000000-0000-4000-8000-0000000c5659'),
  120, 'the purchase stores the window it opened with');
select is(pg_temp.outstanding(), 1500000, 'its price and bonus hold the place''s room');

-- ━━━ No saved value lets the hold lapse while the payment can still succeed ━━

select pg_temp.age(100);
select is(pg_temp.outstanding(), 1500000,
  '100 minutes in, the guest can still pay (120-minute window): the hold stands (the fixed 30 minutes would have let it go)');
select is(
  pg_temp.buy('00000000-0000-4000-8000-0000000b5659', '00000000-0000-4000-8000-0000000d5659', '5'::jsonb) ->> 'code',
  'place_cap', 'two guests, one slot: guest B is refused while A''s payment can still succeed, whatever the window is now');
select pg_temp.age(139);
select is(pg_temp.outstanding(), 1500000, 'the hold outlives the window by the settle cron''s 20 minutes');
select pg_temp.age(141);
select is(pg_temp.outstanding(), 0, 'past the window plus 20 minutes an abandoned row no longer holds the room');

-- ━━━ A purchase opened before the save keeps its own window ━━━━━━━━━━━━━━━━

select pg_temp.release();
-- A row from before the key was read: no window stored, ten minutes.
select is(
  pg_temp.buy('00000000-0000-4000-8000-0000000a5659', '00000000-0000-4000-8000-0000000e5659', null) ->> 'ok',
  'true', 'a buy whose caller sends no window opens');
select is(
  (select pay_window_minutes from public.wallet_purchases where request_id = '00000000-0000-4000-8000-0000000e5659'),
  null::smallint, 'and stores none');
select pg_temp.age(29);
select is(pg_temp.outstanding(), 1500000, 'no window stored: held 30 minutes, as before');
select pg_temp.age(31);
select is(pg_temp.outstanding(), 0, 'and not after');

select pg_temp.release();
select is(
  pg_temp.buy('00000000-0000-4000-8000-0000000a5659', '00000000-0000-4000-8000-0000000f5659', '5'::jsonb) ->> 'ok',
  'true', 'a buy under the shortest window opens');
select pg_temp.age(24);
select is(pg_temp.outstanding(), 1500000, 'a 5-minute window holds the room 25 minutes');
select pg_temp.age(26);
select is(pg_temp.outstanding(), 0, 'and not after');

-- ━━━ A value outside the key's range never stops a sale ━━━━━━━━━━━━━━━━━━━━━

select pg_temp.release();
-- One buy per value, each released before the next (one slot); the rows are
-- read afterwards, in a statement of their own.
create temp table window_probe (sent text, purchase_id uuid);
do $$
declare
  v jsonb;
  v_res jsonb;
begin
  foreach v in array array['4'::jsonb, '121'::jsonb, '7.5'::jsonb, '"abc"'::jsonb, '30'::jsonb] loop
    v_res := pg_temp.buy('00000000-0000-4000-8000-0000000a5659', gen_random_uuid(), v);
    insert into window_probe values (v::text, (v_res ->> 'purchase_id')::uuid);
    perform pg_temp.release();
  end loop;
end;
$$;
select is(
  (select array_agg(p.sent || ' -> ' || coalesce(w.pay_window_minutes::text, 'none') order by p.sent collate "C")
     from window_probe p left join public.wallet_purchases w on w.id = p.purchase_id),
  array['"abc" -> none', '121 -> none', '30 -> 30', '4 -> none', '7.5 -> none'],
  'a window that is not an integer 5 to 120 is stored as none (ten minutes); the buy still opens');

select * from finish();
rollback;
