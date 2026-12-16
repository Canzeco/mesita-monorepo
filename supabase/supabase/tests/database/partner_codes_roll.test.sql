-- MESITA-5784 — a partner code that earned in its 12 months renews itself for
-- 12 more; one that did not expires. One partner per case (a partner holds
-- one live code), every id ends in 5784.

begin;

create extension if not exists pgtap with schema public;

select plan(21);

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000a' || lpad(p_n::text, 3, '0') || '5784')::uuid; $$;
create function pg_temp.partner(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000b' || lpad(p_n::text, 3, '0') || '5784')::uuid; $$;
create function pg_temp.expires(p_code text) returns timestamptz language sql as $$
  select expires_at from public.partner_codes where code = p_code; $$;
-- A purchase with the code: its commission kept, taken back whole, or held
-- by a dispute.
create function pg_temp.paid(p_n integer, p_code text, p_what text, p_at timestamptz) returns void language sql as $$
  insert into public.partner_commissions
    (partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency, taken_back_cents, disputed_at, created_at)
  values (pg_temp.partner(p_n), p_code, 'premier', gen_random_uuid(), 9000, 2700, 'usd',
          case when p_what = 'taken_back' then 2700 else 0 end, case when p_what = 'disputed' then now() end, p_at); $$;

insert into auth.users (id) select pg_temp.guest(g) from generate_series(1, 9) g;
insert into public.consumers (id) select pg_temp.guest(g) from generate_series(1, 9) g on conflict do nothing;
insert into public.partners (id, consumer_id) select pg_temp.partner(g), pg_temp.guest(g) from generate_series(1, 9) g;

-- The moment every expired code below expired: one hour ago.
create temp table t_at as select date_trunc('second', now()) - interval '1 hour' as expired_at;

-- 1 EARNED: one purchase two months ago.
insert into public.partner_codes (code, partner_id, created_at, expires_at)
  select 'EARNED5784', pg_temp.partner(1), expired_at - interval '12 months', expired_at from t_at;
select pg_temp.paid(1, 'EARNED5784', 'kept', expired_at - interval '2 months') from t_at;

-- 2 FIRST DAY: one purchase on its first day.
insert into public.partner_codes (code, partner_id, created_at, expires_at)
  select 'TRANSF5784', pg_temp.partner(2), expired_at - interval '12 months', expired_at from t_at;
select pg_temp.paid(2, 'TRANSF5784', 'kept', expired_at - interval '12 months') from t_at;

-- 3 NOPAY: no purchase at all.
insert into public.partner_codes (code, partner_id, created_at, expires_at)
  select 'NOPAY5784', pg_temp.partner(3), expired_at - interval '12 months', expired_at from t_at;

-- 4 UNPAID: only purchases whose commission was taken back whole or is disputed.
insert into public.partner_codes (code, partner_id, created_at, expires_at)
  select 'UNPAID5784', pg_temp.partner(4), expired_at - interval '12 months', expired_at from t_at;
select pg_temp.paid(4, 'UNPAID5784', s, expired_at - interval '1 month') from t_at, unnest(array['taken_back', 'disputed']) s;

-- 5 OFF: deactivated two hours before its date, with a purchase.
insert into public.partner_codes (code, partner_id, created_at, expires_at)
  select 'OFF5784', pg_temp.partner(5), expired_at - interval '12 months', expired_at from t_at;
select pg_temp.paid(5, 'OFF5784', 'kept', expired_at - interval '1 month') from t_at;
update public.partner_codes set deactivated_at = (select expired_at from t_at) - interval '1 hour', deactivated_by = 'partner'
 where code = 'OFF5784';

-- 6 LEFT: its partner left the program; a purchase.
insert into public.partner_codes (code, partner_id, created_at, expires_at)
  select 'LEFT5784', pg_temp.partner(6), expired_at - interval '12 months', expired_at from t_at;
select pg_temp.paid(6, 'LEFT5784', 'kept', expired_at - interval '1 month') from t_at;
update public.partners set deactivated_at = now() where id = pg_temp.partner(6);

-- 7 OLDWINDOW: renewed once; its only purchase is from the year before.
insert into public.partner_codes (code, partner_id, created_at, expires_at, renewed_at)
  select 'OLDWIN5784', pg_temp.partner(7), expired_at - interval '24 months', expired_at, expired_at - interval '12 months' from t_at;
select pg_temp.paid(7, 'OLDWIN5784', 'kept', expired_at - interval '13 months') from t_at;

-- 8 MOVEDON: earned, but its partner already made a new code after it ended.
insert into public.partner_codes (code, partner_id, created_at, expires_at)
  select 'OLDCODE5784', pg_temp.partner(8), expired_at - interval '12 months', expired_at from t_at;
select pg_temp.paid(8, 'OLDCODE5784', 'kept', expired_at - interval '1 month') from t_at;
insert into public.partner_codes (code, partner_id, created_at, expires_at)
  select 'NEWCODE5784', pg_temp.partner(8), expired_at + interval '30 minutes', expired_at + interval '12 months' from t_at;

-- 9 LIVE: not at its date yet, with a purchase.
insert into public.partner_codes (code, partner_id, created_at, expires_at)
  select 'LIVE5784', pg_temp.partner(9), now() - interval '1 month', now() + interval '11 months' from t_at;
select pg_temp.paid(9, 'LIVE5784', 'kept', now() - interval '1 day') from t_at;

-- ━━━ Access (auth) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  not exists (
    select 1 from unnest(array['anon', 'authenticated']) r,
                  unnest(array['public.partner_codes_roll()', 'public.partner_code_renews(text)']) f
     where has_function_privilege(r, f, 'EXECUTE')),
  'anon and authenticated cannot run the roll or the rule'
);

-- ━━━ The rule the check reads during the grace day ━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select array_agg(code order by code) from public.partner_codes
    where code like '%5784' and public.partner_code_renews(code)),
  array['EARNED5784', 'LIVE5784', 'TRANSF5784'],
  'before the roll the rule says only the earned codes renew'
);

-- ━━━ The first run ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table t_live as select expires_at from public.partner_codes where code = 'LIVE5784';
create temp table t_first as select public.partner_codes_roll() as r;

select ok((select (r->>'renewed')::int >= 2 from t_first), 'the run answers how many it renewed');
select ok((select (r->>'let_expire')::int >= 5 from t_first), 'the run answers how many it let expire');

select is(pg_temp.expires('EARNED5784'), (select expired_at + interval '12 months' from t_at),
  'money: a code with one purchase in its 12 months gets expires_at exactly 12 months after the old one');
select ok((select renewed_at is not null and renewed_at > (select expired_at from t_at) from public.partner_codes where code = 'EARNED5784'),
  'the renewal stamps renewed_at');
select is(pg_temp.expires('TRANSF5784'), (select expired_at + interval '12 months' from t_at),
  'a purchase on the code''s first day counts');

select is(pg_temp.expires('NOPAY5784'), (select expired_at from t_at), 'a code with no purchase stays expired');
select is((select renewed_at from public.partner_codes where code = 'NOPAY5784'), null::timestamptz, 'and is not stamped');
select is(pg_temp.expires('UNPAID5784'), (select expired_at from t_at),
  'money: a code whose commissions were all taken back or are disputed stays expired');
select is(pg_temp.expires('OFF5784'), (select expired_at from t_at), 'a deactivated code is not renewed');
select is(pg_temp.expires('LEFT5784'), (select expired_at from t_at), 'the code of a partner who left is not renewed');
select is(pg_temp.expires('OLDWIN5784'), (select expired_at from t_at),
  'a purchase from before the last 12 months does not renew it');
select is(pg_temp.expires('OLDCODE5784'), (select expired_at from t_at),
  'a partner who made a new code is not renewed on the old one');
select is(pg_temp.expires('LIVE5784'), (select expires_at from t_live),
  'a code not yet at its date is not touched');

-- ━━━ An expired code's partner creates another ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select lives_ok(
  $$ insert into public.partner_codes (code, partner_id, expires_at) values ('NOPAYNEW5784', pg_temp.partner(3), now() + interval '12 months') $$,
  'the partner of a code that stayed expired can create a new one'
);
select lives_ok(
  $$ insert into public.partner_codes (code, partner_id, expires_at) values ('UNPAIDNEW5784', pg_temp.partner(4), now() + interval '12 months') $$,
  'so can the partner whose commissions were all taken back or disputed'
);
select throws_ok(
  $$ insert into public.partner_codes (code, partner_id, expires_at) values ('EARNEDNEW5784', pg_temp.partner(1), now() + interval '12 months') $$,
  '23P01', null, 'a renewed code is live again: its partner cannot hold a second one'
);

-- ━━━ The second run changes nothing ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table t_before as
  select code, expires_at, renewed_at from public.partner_codes where code like '%5784';
create temp table t_second as select public.partner_codes_roll() as r;

select is((select (r->>'renewed')::int from t_second), 0, 'a second run renews nothing');
select is(
  (select count(*)::int from public.partner_codes c join t_before b using (code)
    where c.expires_at is distinct from b.expires_at or c.renewed_at is distinct from b.renewed_at),
  0,
  'a second run changes no code'
);

-- ━━━ The job ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select count(*)::int from cron.job
    where jobname = 'partner-codes-roll' and schedule = '15 0 * * *' and active
      and command = 'select public.partner_codes_roll()'),
  1,
  'the cron job exists once, daily, and runs the roll'
);

select * from finish();
rollback;
