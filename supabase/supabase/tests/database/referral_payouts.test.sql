-- MESITA-7132 — paying referral commissions (money): where a commission
-- stands is worked out from its facts; all of a person's payable commissions
-- in one currency and one Stripe mode go in one payout, counted here and
-- never by the caller; what was taken back after a payment comes off the
-- next one; a payout that came back makes its commissions payable again;
-- nothing opens while the flag is off, the account is not set, or the person
-- has no bank account; test and live never mix.

begin;

create extension if not exists pgtap with schema public;

select plan(52);

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000a0' || p_n::text || '7132')::uuid; $$;
create function pg_temp.partner(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000b0' || p_n::text || '7132')::uuid; $$;
create function pg_temp.c(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000' || lpad(p_n::text, 2, '0') || '132')::uuid; $$;
create function pg_temp.press(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000d' || lpad(p_n::text, 2, '0') || '7132')::uuid; $$;
create function pg_temp.flag(p_on boolean) returns void language sql as $$
  update public.app_config set feature_flags = feature_flags || jsonb_build_object('global_payouts', p_on) where id = 1; $$;
-- Commission n of partner p: final two days ago unless said, the buyer's
-- money available p_available from now (null: Stripe's date not read yet).
create function pg_temp.earn(p_n integer, p_partner integer, p_cents integer, p_currency text default 'usd',
                             p_final boolean default true, p_available interval default '-1 day',
                             p_livemode boolean default false)
returns void language sql as $$
  insert into public.partner_commissions
    (id, partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency, livemode, final_at, available_on)
  values (pg_temp.c(p_n), pg_temp.partner(p_partner), 'PAY' || p_partner::text || '7132', 'premier', gen_random_uuid(),
          p_cents * 4, p_cents, p_currency, p_livemode,
          case when p_final then now() - interval '2 days' end, now() + p_available); $$;
-- One press of Pay: press n, for guest g, paying these commissions.
create function pg_temp.open(p_press integer, p_guest integer, p_pays integer[], p_cents integer,
                             p_currency text default 'usd', p_livemode boolean default false)
returns jsonb language sql as $$
  select public.referral_payout_open(pg_temp.press(p_press), pg_temp.guest(p_guest), p_livemode, 'referral',
    (select array_agg(pg_temp.c(t)) from unnest(p_pays) t), p_cents, p_currency, pg_temp.guest(9)); $$;
-- A person's ledger in one currency, test mode.
create function pg_temp.ledger(p_partner integer, p_currency text default 'usd')
returns bigint[] language sql as $$
  select array[unpaid_cents, payable_cents, sent_cents, debt_cents, amount_cents]
    from public.referral_ledger(false, pg_temp.partner(p_partner)) where currency = p_currency; $$;

-- Guests 1, 2, 4 and 5 hold a code; guest 3 does not. Only guest 1 has a
-- bank account at first.
insert into auth.users (id) select pg_temp.guest(g) from generate_series(1, 5) g;
insert into public.consumers (id) select pg_temp.guest(g) from generate_series(1, 5) g on conflict do nothing;
insert into public.partners (id, consumer_id) select pg_temp.partner(g), pg_temp.guest(g) from unnest(array[1, 2, 4, 5]) g;
insert into public.partner_codes (code, partner_id, expires_at)
  select 'PAY' || g::text || '7132', pg_temp.partner(g), now() + interval '12 months' from unnest(array[1, 2, 4, 5]) g;
insert into public.payees (consumer_id, livemode, stripe_recipient_id, stripe_payout_method_id, ready) values
  (pg_temp.guest(1), false, 'acct_7132a', 'bank_1', true);

-- ━━━ Access, and what ships ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not exists (
    select 1 from unnest(array['anon', 'authenticated']) r,
           unnest(array[
             'public.partner_commission_standing(boolean, uuid)',
             'public.referral_ledger(boolean, uuid)',
             'public.referral_payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid)',
             'public.partner_commissions_to_step(boolean, integer)']) f
     where has_function_privilege(r, f, 'execute')),
  'a client role can run none of the four functions'
);
select ok(
  has_function_privilege('service_role', 'public.referral_payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid)', 'execute')
  and has_function_privilege('service_role', 'public.referral_ledger(boolean, uuid)', 'execute')
  and has_function_privilege('service_role', 'public.partner_commission_standing(boolean, uuid)', 'execute')
  and has_function_privilege('service_role', 'public.partner_commissions_to_step(boolean, integer)', 'execute'),
  'service_role runs them'
);
select is(
  (select count(*)::int from public.payout_config where referral_min_usd_cents is not null or referral_wait_days is not null),
  0, 'no minimum and no extra wait is set'
);

-- ━━━ Where a commission stands ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.earn(1, 1, 10000);
select pg_temp.earn(2, 1, 5000, 'usd', false);
select pg_temp.earn(3, 1, 5000, 'usd', true, '1 day');
select pg_temp.earn(4, 1, 4000, 'usd', true, null);
select pg_temp.earn(5, 1, 3000);
update public.partner_commissions set disputed_at = now() where id = pg_temp.c(5);
select pg_temp.earn(6, 1, 2000);
update public.partner_commissions set taken_back_cents = 2000 where id = pg_temp.c(6);
select pg_temp.earn(7, 1, 10000);
update public.partner_commissions set taken_back_cents = 3000 where id = pg_temp.c(7);
select pg_temp.earn(8, 1, 6000, 'usd', true, '-1 day', true);
select pg_temp.earn(9, 1, 9000, 'mxn');
-- One an old transfer paid.
select pg_temp.earn(10, 1, 1000);
update public.partner_commissions set stripe_transfer_id = 'tr_7132_old', status = 'transferred', transferred_at = now()
 where id = pg_temp.c(10);
select pg_temp.earn(20, 2, 8000);

select is(
  (select array_agg(standing || ' ' || kept_cents order by commission_id)
     from public.partner_commission_standing(false, pg_temp.partner(1))),
  array['payable 10000', 'clearing 5000', 'clearing 5000', 'clearing 4000', 'on_hold 3000', 'void 0', 'payable 7000', 'payable 9000'],
  'payable, not final, money not available, date not read, disputed, all taken back, part taken back; the live one is not read'
);
select is(
  (select count(*)::int from public.partner_commission_standing(false, pg_temp.partner(1)) where commission_id = pg_temp.c(10)),
  0, 'a commission an old transfer paid is never counted again'
);
select is(pg_temp.ledger(1), array[34000, 17000, 0, 0, 17000]::bigint[],
  'the ledger: 34000 not sent, 17000 of it payable, nothing sent, nothing owed back, the next payout 17000');
select is(
  (select pays from public.referral_ledger(false, pg_temp.partner(1)) where currency = 'usd'),
  array[pg_temp.c(1), pg_temp.c(7)], 'and it pays the two payable commissions'
);
select is(
  (select array[amount_cents::text, pays::text] from public.referral_ledger(true, pg_temp.partner(1))),
  array['6000', array[pg_temp.c(8)]::text], 'live mode counts only the live commission'
);

-- ━━━ Nothing opens until everything is true ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.flag(false);
select is(pg_temp.open(1, 1, '{1,7}', 17000), '{"code": "not_available"}'::jsonb, 'nothing opens with the flag off');
select pg_temp.flag(true);
select is(pg_temp.open(1, 1, '{1,7}', 17000), '{"code": "not_set_up"}'::jsonb, 'nor with no account for commissions');
update public.payout_config set referral_account = 'fa_mesita' where livemode = false;
select is(pg_temp.open(1, 1, '{1,7}', 16000), '{"code": "changed"}'::jsonb, 'an amount that is not what the rows add up to is refused');
select is(pg_temp.open(1, 1, '{1,2,7}', 17000), '{"code": "changed"}'::jsonb, 'so is a list with a commission that is not payable');
select is(pg_temp.open(1, 2, '{20}', 8000), '{"code": "needs_bank"}'::jsonb, 'a person with no bank account is not paid');
select is(pg_temp.open(1, 3, '{1}', 10000), '{"code": "nothing_ready"}'::jsonb, 'a guest with no code has nothing to be paid');
select ok(
  not exists (select 1 from public.payouts where kind = 'referral')
  and not exists (select 1 from public.partner_commissions where payout_id is not null),
  'and none of it wrote a payout or linked a commission'
);
select throws_ok(
  $$ select public.referral_payout_open(pg_temp.press(1), pg_temp.guest(1), false, 'refund', array[pg_temp.c(1)], 10000, 'usd', pg_temp.guest(9)) $$,
  '22023', null, 'it pays commissions only'
);

-- ━━━ One payout for everything payable ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table first_7132 as select pg_temp.open(1, 1, '{7,1}', 17000) r;
select is((select r ->> 'result' from first_7132), 'opened', 'a press opens one payout');
select is(
  (select (r -> 'payout' ->> 'amount_cents') || ' ' || (r -> 'payout' ->> 'financial_account') || ' ' || (r -> 'payout' ->> 'status') from first_7132),
  '17000 fa_mesita sending', 'for the whole amount, from the account for commissions'
);
select is(
  (select array_agg(id order by id) from public.partner_commissions
    where payout_id = (select (r -> 'payout' ->> 'id')::uuid from first_7132)),
  array[pg_temp.c(1), pg_temp.c(7)], 'both commissions are linked to it'
);
select is(
  (select (x.r ->> 'result') || ' ' || ((x.r -> 'payout' ->> 'id') = (select f.r -> 'payout' ->> 'id' from first_7132 f))::text
     from (select pg_temp.open(1, 1, '{1,7}', 17000) r) x),
  'joined true', 'the same press again answers the same payout'
);
select is(
  (select (x.r ->> 'result') || ' ' || ((x.r -> 'payout' ->> 'id') = (select f.r -> 'payout' ->> 'id' from first_7132 f))::text
     from (select pg_temp.open(2, 1, '{1,7}', 17000) r) x),
  'taken true', 'another press for the same commissions answers it too'
);
select is(pg_temp.open(2, 1, '{2}', 5000), '{"code": "nothing_ready"}'::jsonb, 'a commission still clearing is not paid');
select is(pg_temp.ledger(1), array[17000, 0, 17000, 0, 0]::bigint[], 'the ledger: 17000 sent, nothing payable');

-- ━━━ Taken back after the payment ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.payouts set status = 'posted', posted_at = now(), stripe_payout_id = 'poi_7132_1' where request_id = pg_temp.press(1);
update public.partner_commissions set taken_back_cents = 2000 where id = pg_temp.c(1);
update public.partner_commissions set available_on = now() - interval '1 hour' where id = pg_temp.c(3);

select is(pg_temp.ledger(1), array[17000, 5000, 17000, 2000, 3000]::bigint[],
  'a refund of 2000 after the payment is owed back, and the next payout of 5000 sends 3000');
select is(pg_temp.open(3, 1, '{3}', 5000), '{"code": "changed"}'::jsonb, 'the amount without the take-back is refused');
select is(pg_temp.open(3, 1, '{3}', 3000) ->> 'result', 'opened', 'the amount less the take-back opens');
select is(pg_temp.ledger(1), array[12000, 0, 20000, 0, 0]::bigint[], 'and nothing is owed back any more');

-- More owed back than is payable: nothing is sent, the debt stays.
update public.partner_commissions set taken_back_cents = 10000 where id = pg_temp.c(7);
update public.partner_commissions set available_on = now() - interval '1 hour' where id = pg_temp.c(4);
select is(pg_temp.open(4, 1, '{4}', 4000), '{"code": "nothing_ready"}'::jsonb, 'a debt of 7000 takes all of a payable 4000');
select is(
  (select array[payable_cents, debt_cents, amount_cents] from public.referral_ledger(false, pg_temp.partner(1)) where currency = 'usd'),
  array[4000, 7000, 0]::bigint[], 'and stays owed'
);
update public.partner_commissions set final_at = now() where id = pg_temp.c(2);
select is(pg_temp.open(4, 1, '{2,4}', 2000) ->> 'result', 'opened', 'once 9000 is payable, the payout sends 2000 and pays both commissions');
select is(pg_temp.ledger(1), array[3000, 0, 22000, 0, 0]::bigint[], 'the debt is settled');

-- A dispute on a commission already sent.
update public.partner_commissions set disputed_at = now() where id = pg_temp.c(3);
select is((pg_temp.ledger(1))[4], 5000::bigint, 'a dispute after the payment is owed back while it is open');
update public.partner_commissions set disputed_at = null where id = pg_temp.c(3);
select is((pg_temp.ledger(1))[4], 0::bigint, 'and is not once it is won');

-- ━━━ A payout that came back ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

update public.payouts set status = 'needs_bank', returned_at = now() where request_id = pg_temp.press(4);
select is(
  (select array_agg(standing order by commission_id) from public.partner_commission_standing(false, pg_temp.partner(1))
    where commission_id in (pg_temp.c(2), pg_temp.c(4))),
  array['payable', 'payable'], 'the commissions of a returned payout are payable again'
);
select is(pg_temp.open(5, 1, '{2,4}', 2000) ->> 'result', 'taken', 'but no second payout while the returned one stands');
update public.payouts set status = 'canceled' where request_id = pg_temp.press(4);
select is(pg_temp.open(5, 1, '{2,4}', 2000) ->> 'result', 'opened', 'once it is canceled they are paid again');
select is(
  (select count(*)::int from public.partner_commissions c join public.payouts p on p.id = c.payout_id
    where p.request_id = pg_temp.press(5)),
  2, 'and they point at the new payout'
);

-- ━━━ The numbers Pato sets ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.payees (consumer_id, livemode, stripe_recipient_id, stripe_payout_method_id, ready) values
  (pg_temp.guest(2), false, 'acct_7132b', 'bank_2', true);
update public.payout_config set referral_min_usd_cents = 10000 where livemode = false;
select ok(
  (select below_minimum from public.referral_ledger(false, pg_temp.partner(2)) where currency = 'usd'),
  'with a minimum of 10000 dollar cents, a payout of 8000 is under it'
);
select is(pg_temp.open(6, 2, '{20}', 8000), '{"code": "below_minimum"}'::jsonb, 'and does not open');
select ok(
  not (select below_minimum from public.referral_ledger(false, pg_temp.partner(1)) where currency = 'mxn'),
  'the minimum is for dollars only'
);
update public.payout_config set referral_min_usd_cents = null, referral_wait_days = 30 where livemode = false;
select is(
  (select standing from public.partner_commission_standing(false, pg_temp.partner(2)) where commission_id = pg_temp.c(20)),
  'clearing', 'with a wait of 30 days, money available yesterday is still clearing'
);
select is(pg_temp.open(6, 2, '{20}', 8000), '{"code": "nothing_ready"}'::jsonb, 'and is not paid');
update public.payout_config set referral_wait_days = null where livemode = false;
select is(pg_temp.open(6, 2, '{20}', 8000) ->> 'result', 'opened', 'with neither set it is paid');

-- ━━━ One currency, one mode ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(pg_temp.open(7, 1, '{9}', 9000, 'mxn') ->> 'result', 'opened', 'pesos are their own payout');
select is(pg_temp.open(8, 1, '{8}', 6000, 'usd', true), '{"code": "needs_bank"}'::jsonb,
  'a live commission is not paid to a bank account added in test mode');
select is(pg_temp.open(8, 1, '{8}', 6000, 'usd', false), '{"code": "nothing_ready"}'::jsonb,
  'and test mode does not see it');
select ok((select payout_id is null from public.partner_commissions where id = pg_temp.c(8)), 'it is linked to no payout');

-- ━━━ The nightly money check ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.payees (consumer_id, livemode, stripe_recipient_id, stripe_payout_method_id, ready) values
  (pg_temp.guest(4), false, 'acct_7132d', 'bank_4', true),
  (pg_temp.guest(5), false, 'acct_7132e', 'bank_5', true);

-- Guest 4: 3000 dollar cents paid, then refunded whole; all that is left to
-- pay them is in pesos.
select pg_temp.earn(30, 4, 3000);
select pg_temp.earn(31, 4, 30000, 'mxn');
create temp table open_10 as select pg_temp.open(10, 4, '{30}', 3000) r;
update public.payouts set status = 'posted', posted_at = now(), stripe_payout_id = 'poi_7132_10' where request_id = pg_temp.press(10);
update public.partner_commissions set taken_back_cents = 3000 where id = pg_temp.c(30);

-- Guest 5: a dispute on a paid 4000 came off their next payout, then was won
-- with no commission left to carry the 4000 back to them.
select pg_temp.earn(40, 5, 4000);
create temp table open_11 as select pg_temp.open(11, 5, '{40}', 4000) r;
update public.payouts set status = 'posted', posted_at = now(), stripe_payout_id = 'poi_7132_11' where request_id = pg_temp.press(11);
update public.partner_commissions set disputed_at = now() where id = pg_temp.c(40);
select pg_temp.earn(41, 5, 6000);
create temp table open_12 as select pg_temp.open(12, 5, '{41}', 2000) r;
update public.partner_commissions set disputed_at = null where id = pg_temp.c(40);

create temp table run_7132 as select * from public.wallet_reconcile_run();

select ok(
  (select bool_and(run_ok) from run_7132 where run_check in ('partner_debt_other_currency', 'partner_commission_held')),
  'both referral checks run'
);
select is(
  (select array[subject_kind, detail ->> 'currency', detail ->> 'owed_cents', detail -> 'other_currencies' ->> 0, livemode::text]
     from public.wallet_reconcile_findings
    where check_key = 'partner_debt_other_currency' and detail ->> 'partner_id' = pg_temp.partner(4)::text),
  array['referrer', 'usd', '3000', 'mxn', 'false'],
  'a dollar debt with only pesos left to pay is a finding, in its mode'
);
select is(
  (select array[detail ->> 'owed_cents', detail ->> 'why']
     from public.wallet_reconcile_findings
    where check_key = 'partner_commission_held' and detail ->> 'partner_id' = pg_temp.partner(5)::text),
  array['4000', 'no_commission_left'],
  'money Mesita owes that no commission can carry is a finding'
);
select is(
  (select count(*)::int from public.wallet_reconcile_findings
    where check_key = 'partner_commission_held' and detail ->> 'partner_id' = pg_temp.partner(1)::text),
  0, 'commissions that only wait are not'
);

-- ━━━ What the cron looks at ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select pg_temp.earn(21, 2, 1000, 'usd', false);
select pg_temp.earn(22, 2, 1000, 'usd', true, null);
select pg_temp.earn(23, 2, 1000, 'usd', false);
update public.partner_commissions set taken_back_cents = 1000 where id = pg_temp.c(23);
select pg_temp.earn(24, 2, 1000, 'usd', false, '-1 day', true);
select is(
  (select array_agg(s.id order by s.id) from public.partner_commissions_to_step(false, 1000) s
    where s.id in (pg_temp.c(20), pg_temp.c(21), pg_temp.c(22), pg_temp.c(23), pg_temp.c(24))),
  array[pg_temp.c(21), pg_temp.c(22)],
  'the cron reads a purchase not final and a date not read, never a settled, void or live one'
);

select * from finish();
rollback;
