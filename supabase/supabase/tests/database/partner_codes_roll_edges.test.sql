-- MESITA-5934 — partner code renewal at its edges: one row that raises
-- (23P01, a new code inserted at the same moment) is skipped and every other
-- row still renews; a renewal is at most 30 days late. One partner per case,
-- every id ends in 5934.

begin;

create extension if not exists pgtap with schema public;

select plan(9);

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000a' || lpad(p_n::text, 3, '0') || '5934')::uuid; $$;
create function pg_temp.partner(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000b' || lpad(p_n::text, 3, '0') || '5934')::uuid; $$;
create function pg_temp.expires(p_code text) returns timestamptz language sql as $$
  select expires_at from public.partner_codes where code = p_code; $$;
create function pg_temp.paid(p_n integer, p_code text, p_at timestamptz) returns void language sql as $$
  insert into public.partner_commissions
    (partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency, status, created_at)
  values (pg_temp.partner(p_n), p_code, 'premier', gen_random_uuid(), 9000, 2700, 'usd', 'pending', p_at); $$;
-- An earned code that expired p_ago ago.
create function pg_temp.earned(p_n integer, p_code text, p_ago interval) returns void language sql as $$
  insert into public.partner_codes (code, partner_id, created_at, expires_at)
    values (p_code, pg_temp.partner(p_n), date_trunc('second', now()) - p_ago - interval '12 months', date_trunc('second', now()) - p_ago);
  select pg_temp.paid(p_n, p_code, date_trunc('second', now()) - p_ago - interval '1 month'); $$;

insert into auth.users (id) select pg_temp.guest(g) from generate_series(1, 5) g;
insert into public.consumers (id) select pg_temp.guest(g) from generate_series(1, 5) g on conflict do nothing;
insert into public.partners (id, consumer_id) select pg_temp.partner(g), pg_temp.guest(g) from generate_series(1, 5) g;

select pg_temp.earned(1, 'FIRST5934', interval '3 hours');
select pg_temp.earned(2, 'BOOM5934', interval '2 hours');
select pg_temp.earned(3, 'LAST5934', interval '1 hour');
select pg_temp.earned(4, 'LATE5934', interval '29 days');
select pg_temp.earned(5, 'TOOLATE5934', interval '31 days');

create temp table t_before as select code, expires_at from public.partner_codes where code like '%5934';

-- ━━━ The late-renewal cap ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(public.partner_code_renews('LATE5934'), 'an earned code 29 days past its date still renews');
select ok(not public.partner_code_renews('TOOLATE5934'), 'an earned code 31 days past its date does not: a renewal is at most 30 days late');

-- ━━━ One row raises 23P01 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- What a partner's new code inserted at the same moment does to the renewal
-- of their old one: the exclusion constraint refuses the overlap. Stood in
-- for by a trigger that raises it for one code (rolled back with the test).

create function public.t5934_boom() returns trigger language plpgsql as $$
begin
  if new.code = 'BOOM5934' then
    raise exception 'conflicting key value violates exclusion constraint "partner_codes_one_live_per_partner"'
      using errcode = '23P01';
  end if;
  return new;
end $$;
create trigger t5934_boom before update on public.partner_codes for each row execute function public.t5934_boom();

create temp table t_run as select public.partner_codes_roll() as r;

select ok((select (r->>'skipped')::int >= 1 from t_run), 'the run answers how many rows it skipped');
select is(pg_temp.expires('BOOM5934'), (select expires_at from t_before where code = 'BOOM5934'),
  'the row that raised 23P01 is left as it was');
select is(pg_temp.expires('FIRST5934'), (select expires_at + interval '12 months' from t_before where code = 'FIRST5934'),
  'money: a code rolled before the bad row is renewed');
select is(pg_temp.expires('LAST5934'), (select expires_at + interval '12 months' from t_before where code = 'LAST5934'),
  'money: a code rolled after the bad row is renewed too');
select is(pg_temp.expires('LATE5934'), (select expires_at + interval '12 months' from t_before where code = 'LATE5934'),
  'a code 29 days late renews at its old date plus 12 months');
select is(pg_temp.expires('TOOLATE5934'), (select expires_at from t_before where code = 'TOOLATE5934'),
  'a code 31 days late stays expired');

-- ━━━ The next run, the conflict gone, renews the skipped row ━━━━━━━━━━━━━━━━━

drop trigger t5934_boom on public.partner_codes;
select public.partner_codes_roll();
select is(pg_temp.expires('BOOM5934'), (select expires_at + interval '12 months' from t_before where code = 'BOOM5934'),
  'a skipped row is renewed by the next run once nothing refuses it');

select * from finish();
rollback;
