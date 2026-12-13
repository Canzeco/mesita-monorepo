-- MESITA-5685 — the Partners program's tables: EF-only, one live code per
-- partner, a code is 3 to 15 (MESITA-6740) capital letters and digits, and one commission
-- per purchase.

begin;

create extension if not exists pgtap with schema public;

select plan(17);

create function pg_temp.guest(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000a0' || p_n::text || '5685')::uuid; $$;
create function pg_temp.partner(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-00000b0' || p_n::text || '5685')::uuid; $$;

insert into auth.users (id) select pg_temp.guest(g) from generate_series(1, 2) g;
insert into public.consumers (id) select pg_temp.guest(g) from generate_series(1, 2) g on conflict do nothing;
insert into public.partners (id, consumer_id) select pg_temp.partner(g), pg_temp.guest(g) from generate_series(1, 2) g;

-- ━━━ Access (auth) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  (select bool_and(c.relrowsecurity) from pg_class c
     where c.oid in ('public.partners'::regclass, 'public.partner_codes'::regclass, 'public.partner_commissions'::regclass))
    and not exists (select 1 from pg_policies where schemaname = 'public'
                      and tablename in ('partners', 'partner_codes', 'partner_commissions')),
  'the three partner tables have RLS on and no policy'
);
select ok(
  not exists (
    select 1
      from unnest(array['anon', 'authenticated']) r,
           unnest(array['public.partners', 'public.partner_codes', 'public.partner_commissions']) t,
           unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege(r, t, p)),
  'anon and authenticated can read or write none of the three tables'
);

-- ━━━ A guest is one partner ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  $$ insert into public.partners (consumer_id) values (pg_temp.guest(1)) $$,
  '23505', null, 'a second partner row for the same guest is refused'
);

-- ━━━ The code's shape ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  $$ insert into public.partner_codes (code, partner_id, expires_at) values ('abc', pg_temp.partner(1), now() + interval '12 months') $$,
  '23514', null, 'abc is refused as a code'
);
select throws_ok(
  $$ insert into public.partner_codes (code, partner_id, expires_at) values ('ABCDEFGHIJKLMNOP', pg_temp.partner(1), now() + interval '12 months') $$,
  '23514', null, 'ABCDEFGHIJKLMNOP (16 characters) is refused as a code'
);
select throws_ok(
  $$ insert into public.partner_codes (code, partner_id, expires_at) values ('AB CD', pg_temp.partner(1), now() + interval '12 months') $$,
  '23514', null, 'AB CD is refused as a code'
);
select lives_ok(
  $$ insert into public.partner_codes (code, partner_id, created_at, expires_at)
     values ('MESA2026', pg_temp.partner(1), now() - interval '1 day', now() + interval '12 months') $$,
  'MESA2026 is accepted as a code'
);

-- ━━━ One live code per partner ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select throws_ok(
  $$ insert into public.partner_codes (code, partner_id, expires_at) values ('MESA2027', pg_temp.partner(1), now() + interval '12 months') $$,
  '23P01', null, 'a second live code for the same partner is refused'
);
select throws_ok(
  $$ insert into public.partner_codes (code, partner_id, expires_at) values ('MESA2026', pg_temp.partner(2), now() + interval '12 months') $$,
  '23505', null, 'another partner cannot take a code string that exists'
);

update public.partner_codes set deactivated_at = now(), deactivated_by = 'admin' where code = 'MESA2026';
select lives_ok(
  $$ insert into public.partner_codes (code, partner_id, expires_at) values ('MESA2027', pg_temp.partner(1), now() + interval '12 months') $$,
  'after the first code is deactivated a new one is accepted'
);
select throws_ok(
  $$ insert into public.partner_codes (code, partner_id, expires_at) values ('MESA2026', pg_temp.partner(2), now() + interval '12 months') $$,
  '23505', null, 'a deactivated code string is still not free for another partner'
);

-- Partner 2: a code that ran its 12 months and was not renewed.
insert into public.partner_codes (code, partner_id, created_at, expires_at)
  values ('OLDCODE', pg_temp.partner(2), now() - interval '13 months', now() - interval '1 month');
select lives_ok(
  $$ insert into public.partner_codes (code, partner_id, expires_at) values ('NEWCODE', pg_temp.partner(2), now() + interval '12 months') $$,
  'after the first code expired a new one is accepted'
);

-- ━━━ One commission per purchase (money) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

insert into public.partner_commissions (partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency)
  values (pg_temp.partner(1), 'MESA2027', 'premier', '00000000-0000-4000-8000-0000000c5685', 900000, 270000, 'mxn');

select throws_ok(
  $$ insert into public.partner_commissions (partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency)
     values (pg_temp.partner(2), 'NEWCODE', 'premier', '00000000-0000-4000-8000-0000000c5685', 900000, 270000, 'mxn') $$,
  '23505', null, 'a second commission for the same purchase is refused, whoever the partner'
);
select throws_ok(
  $$ insert into public.partner_commissions (partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency)
     values (pg_temp.partner(1), 'MESA2027', 'place_create', '00000000-0000-4000-8000-0000000d5685', 1000, 1001, 'mxn') $$,
  '23514', null, 'a commission larger than the amount paid is refused'
);
select throws_ok(
  $$ insert into public.partner_commissions (partner_id, code, purchase_kind, purchase_id, amount_paid_cents, commission_cents, currency)
     values (pg_temp.partner(1), 'NEWCODE', 'place_create', '00000000-0000-4000-8000-0000000e5685', 1000, 300, 'mxn') $$,
  '23503', null, 'a commission cannot name a code that belongs to another partner'
);

-- ━━━ The paths the commission sweep embeds along (MESITA-6819, money) ━━━━━━━
-- The pending-ready read embeds partner_codes!inner(partners!inner(payouts_ready)):
-- PostgREST resolves it only along these two foreign keys. The test fake in
-- functions/_shared/partners/commission.test.ts (EMBEDS) mirrors them.

select fk_ok('public', 'partner_commissions', array['partner_id', 'code'], 'public', 'partner_codes', array['partner_id', 'code'],
  'a commission points at its code (partner_id, code): the sweep reaches the partner through it');
select fk_ok('public', 'partner_codes', 'partner_id', 'public', 'partners', 'id',
  'a code points at its partner: the sweep reads payouts_ready through it');

select * from finish();
rollback;
