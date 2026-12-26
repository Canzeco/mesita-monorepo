-- MESITA-5598 (Genesis A3) — a credit line request carries the questionnaire's
-- answers: stored on its row, frozen with the signed terms, read by Admin.
--
-- What a failure here would cost: answers the owner signed with a request
-- edited afterwards (the record Mesita decided on is no longer the one that
-- was sent), or a line that gains answers nobody gave.

begin;

create extension if not exists pgtap with schema public;

select plan(13);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5598');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015598', 'mesita-5598-answers', 'active', 'generating', 'MXN', 'Answers Probe');

create or replace function pg_temp.answers(p_locations int default 3)
returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('key', 'legal_name', 'label', 'Legal name of the business',
                       'value', 'Probe SA de CV', 'display', 'Probe SA de CV'),
    jsonb_build_object('key', 'locations', 'label', 'Number of locations',
                       'value', p_locations, 'display', p_locations::text),
    jsonb_build_object('key', 'issues_invoices', 'label', 'Does the business issue invoices (CFDI)?',
                       'value', true, 'display', 'Yes'))
$$;

-- A signed request as business-credit-line-request writes it.
create or replace function pg_temp.request(p_request uuid, p_questionnaire jsonb, p_signed_at timestamptz)
returns uuid language sql as $$
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_at, questionnaire)
  values ('00000000-0000-4000-8000-000000015598', false, p_request, 100000, 'mxn', 18, current_date,
          'ecb', 1800000, 200, 1000, 500,
          'credit-2026-12', (select sha256 from public.credit_terms where version = 'credit-2026-12'),
          'pending', p_signed_at, p_questionnaire)
  returning id
$$;

-- ━━━ The column ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select col_type_is('public', 'place_credit_lines', 'questionnaire', 'jsonb', 'the answers are a jsonb column on the line');
select col_is_null('public', 'place_credit_lines', 'questionnaire', 'nullable: a line sent without a questionnaire reads null');
select ok(
  not has_table_privilege('anon', 'public.place_credit_lines', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_credit_lines', 'SELECT'),
  'the answers stay EF-only with the rest of the line');

-- ━━━ A line without answers ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- Lines signed before the answers were required. The door refuses a new
-- request without them (MESITA-5651, credit-line-send.test.ts); the column
-- stays nullable for these.

create temp table l0 as
  select pg_temp.request('00000000-0000-4000-8000-0000000b5598', null, now() - interval '2 days') as id;
select is((select questionnaire from public.place_credit_lines where id = (select id from l0)), null,
  'a line stored without answers reads none');
select throws_ok(
  $$update public.place_credit_lines set questionnaire = pg_temp.answers() where id = (select id from l0)$$,
  '23514', null, 'a line sent without answers never gains them');
select is(
  public.admin_decide_credit_line((select id from l0), 'reject', 'No answers', '00000000-0000-4000-8000-0000000a5598', 'standard') ->> 'ok',
  'true', 'a decision still goes through: only the answers are frozen');

-- ━━━ A line with answers ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table l1 as
  select pg_temp.request('00000000-0000-4000-8000-0000000c5598', pg_temp.answers(), now() - interval '1 day') as id;
select is((select questionnaire from public.place_credit_lines where id = (select id from l1)), pg_temp.answers(),
  'a request stores its answers as asked and answered');
select throws_ok(
  $$update public.place_credit_lines set questionnaire = pg_temp.answers(4) where id = (select id from l1)$$,
  '23514', null, 'stored answers cannot be edited');
select throws_ok(
  $$update public.place_credit_lines set questionnaire = null where id = (select id from l1)$$,
  '23514', null, 'nor removed');
select is(
  public.admin_decide_credit_line((select id from l1), 'approve', null, '00000000-0000-4000-8000-0000000a5598', 'standard') ->> 'ok',
  'true', 'a line with answers is decided as any other: the freeze never refuses it');

-- One request_id, inserted a second time in this same transaction: the
-- unique key keeps one row, so a second send (other answers) reaches the
-- door as 23505 and it answers request_id_conflict. Not two overlapping
-- transactions: the key is what makes those safe, and it is what is pinned.
select throws_ok(
  $$select pg_temp.request('00000000-0000-4000-8000-0000000c5598', pg_temp.answers(4), now())$$,
  '23505', null, 'one request_id is one row, whatever answers the second send carries');

select throws_ok(
  $$select pg_temp.request('00000000-0000-4000-8000-0000000d5598', '{"legal_name": "Probe"}'::jsonb, now())$$,
  '23514', null, 'the stored questionnaire is an array');

-- ━━━ Admin reads them ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is(
  (select jsonb_object_agg(l ->> 'id', l -> 'questionnaire')
     from jsonb_array_elements(public.admin_credit_lines(false) -> 'lines') l
    where l ->> 'place_id' = '00000000-0000-4000-8000-000000015598'),
  jsonb_build_object((select id::text from l0), null, (select id::text from l1), pg_temp.answers()),
  'admin_credit_lines returns each line''s answers, null on a line without');

select * from finish();
rollback;
