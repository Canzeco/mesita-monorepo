-- MESITA-3163 — the Premier years: premier_add_days. Money: days stack in
-- grant order, back to back; a replay never adds twice; one renewal queues
-- behind a running year. Premier is the one plan, tier 1. now() is the
-- transaction's start, so every expected end is exact.

begin;

create extension if not exists pgtap with schema public;

select plan(24);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000163000', 'mesita-163000-probe', 'active', 'ready', 'USD', 'Refill Stack'),
  ('00000000-0000-4000-8000-000000163001', 'mesita-163001-probe', 'archived', 'ready', 'USD', 'Refill Archived'),
  ('00000000-0000-4000-8000-000000163002', 'mesita-163002-probe', 'paused', 'ready', 'USD', 'Refill Disabled'),
  ('00000000-0000-4000-8000-000000163007', 'mesita-163007-probe', 'active', 'ready', 'USD', 'Refill Boundary'),
  ('00000000-0000-4000-8000-000000163011', 'mesita-163011-probe', 'active', 'ready', 'USD', 'Renewed');
update public.place_google set google_name = 'Refill Stack' where place_id = '00000000-0000-4000-8000-000000163000';
update public.place_google set google_name = 'Refill Archived' where place_id = '00000000-0000-4000-8000-000000163001';
update public.place_google set google_name = 'Refill Disabled' where place_id = '00000000-0000-4000-8000-000000163002';
update public.place_google set google_name = 'Refill Boundary' where place_id = '00000000-0000-4000-8000-000000163007';

select ok(
  not has_function_privilege('anon', 'public.premier_add_days(uuid, smallint, integer, text, text, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.premier_add_days(uuid, smallint, integer, text, text, text)', 'EXECUTE')
    and to_regprocedure('public.premier_end_mesita_days(uuid, text)') is null
    and to_regprocedure('public.premier_grant(uuid, smallint, integer, text)') is null
    and to_regprocedure('public.premier_set_grant(uuid, smallint, integer, text)') is null
    and to_regprocedure('public.premier_end_grant(uuid)') is null,
  'the Refill writer is service-role only; premier_grant, premier_set_grant, premier_end_grant and premier_end_mesita_days are gone'
);

-- ━━━ Stacking ━━━
select is(
  premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 30, 'admin', 'probe@mesita.ai', 'a1') ->> 'result',
  'ok',
  '30 days on a place with nothing running'
);

select is(
  (select premier_tier from public.places where id = '00000000-0000-4000-8000-000000163000'),
  1::smallint,
  'the days are live at once: Premier'
);

select is(
  (premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 10, 'purchase', null, 'a2') ->> 'ends_at_2x')::timestamptz,
  now() + interval '40 days',
  'bought days queue after the running ones'
);

select ok(
  (select count(*) = 1 and min(starts_at) = now() and min(ends_at) = now() + interval '30 days'
     from public.place_manual_premier
    where place_id = '00000000-0000-4000-8000-000000163000' and request_id = 'a1'),
  'the running row keeps its start and its end'
);

select is(
  (premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 8, 'purchase', null, 'a3') ->> 'ends_at_2x')::timestamptz,
  now() + interval '48 days',
  'a third grant queues after both'
);

select is(
  (select array_agg(request_id order by starts_at) from public.place_manual_premier
    where place_id = '00000000-0000-4000-8000-000000163000' and ends_at > now()),
  array['a1', 'a2', 'a3'],
  'the chain: grant order, back to back'
);

select is(
  premier_add_days('00000000-0000-4000-8000-000000163000', 2::smallint, 5, 'purchase', null, 'a4') ->> 'code',
  'tier_invalid',
  'any tier but 1 is refused'
);

-- ━━━ Replay ━━━
select is(
  premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 30, 'admin', 'probe@mesita.ai', 'a1') ->> 'replayed',
  'true',
  'the same request_id again is answered replayed'
);

select is(
  (select count(*)::int from public.place_manual_premier where place_id = '00000000-0000-4000-8000-000000163000'),
  3,
  'a replay adds no row'
);

-- ━━━ Cap: 731 queued days, a year and one renewal (48 queued) ━━━
select is(
  premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 318, 'admin', 'probe@mesita.ai', 'a5') ->> 'result',
  'ok',
  '366 queued days is allowed'
);

select is(
  premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 366, 'admin', 'probe@mesita.ai', 'a6') ->> 'code',
  'cap_reached',
  'more than 731 queued days is refused'
);

select is(
  premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 365, 'admin', 'probe@mesita.ai', 'a7') ->> 'result',
  'ok',
  'exactly 731 queued days is allowed'
);

-- ━━━ Refusals ━━━
select is(
  premier_add_days('00000000-0000-4000-8000-00000000ffff', 1::smallint, 30, 'admin', 'probe@mesita.ai', 'r1') ->> 'code',
  'not_found',
  'an unknown place is refused not_found'
);

select is(
  premier_add_days('00000000-0000-4000-8000-000000163001', 1::smallint, 30, 'admin', 'probe@mesita.ai', 'r2') ->> 'code',
  'archived',
  'an archived place is refused'
);

select is(
  premier_add_days('00000000-0000-4000-8000-000000163002', 1::smallint, 30, 'admin', 'probe@mesita.ai', 'r3') ->> 'code',
  'unlisted',
  'a Disabled place is refused unlisted'
);

select is(
  premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 0, 'admin', 'probe@mesita.ai', 'r4') ->> 'code',
  'days_invalid',
  'zero days is refused'
);

select is(
  premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 367, 'admin', 'probe@mesita.ai', 'r5') ->> 'code',
  'days_invalid',
  'over 366 days in one add is refused'
);

select throws_ok(
  $$insert into public.place_manual_premier (place_id, tier, starts_at, ends_at, request_id)
    values ('00000000-0000-4000-8000-000000163000', 1, now() - interval '1 year', now() - interval '1 year', 'a3')$$,
  '23505', null,
  'request_id is unique per place'
);

-- ━━━ Boundary: one row ends as the next starts, then the last one ends ━━━
insert into public.place_manual_premier (place_id, tier, starts_at, ends_at, request_id) values
  ('00000000-0000-4000-8000-000000163007', 1, now() - interval '10 days', now(), 'b1'),
  ('00000000-0000-4000-8000-000000163007', 1, now(), now() + interval '5 days', 'b2');
select place_premiers_recompute_due();

select is(
  (select premier_tier from public.places where id = '00000000-0000-4000-8000-000000163007'),
  1::smallint,
  'at the exact boundary the queued row runs: the place stays Premier'
);

update public.place_manual_premier set starts_at = starts_at - interval '20 days', ends_at = ends_at - interval '20 days'
 where place_id = '00000000-0000-4000-8000-000000163007';
select place_premiers_recompute_due();

select is(
  (select premier_tier from public.places where id = '00000000-0000-4000-8000-000000163007'),
  0::smallint,
  'with its last day gone the cron takes the level away'
);

-- ━━━ A renewal queues behind the running year, once ━━━
insert into public.place_manual_premier (place_id, tier, starts_at, ends_at, source, request_id) values
  ('00000000-0000-4000-8000-000000163011', 1, now() - interval '65 days', now() + interval '300 days', 'purchase', 'v1');

select is(
  (premier_add_days('00000000-0000-4000-8000-000000163011', 1::smallint, 365, 'purchase', null, 'v2') ->> 'ends_at_2x')::timestamptz,
  now() + interval '665 days',
  'a 365-day renewal is accepted with 300 days left and stacks after them'
);

select is(
  premier_add_days('00000000-0000-4000-8000-000000163011', 1::smallint, 365, 'purchase', null, 'v3') ->> 'code',
  'cap_reached',
  'a second renewal is refused'
);

select ok(
  to_regprocedure('public.premier_upgrade_quote(uuid, integer, integer)') is null
    and to_regprocedure('public.premier_upgrade_apply(uuid, text, integer)') is null,
  'there is no second plan to upgrade to'
);

select * from finish();

rollback;
