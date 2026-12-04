-- MESITA-3163 — Premier Refill (the guest Upgrade days): premier_add_days.
-- Money: days stack 5X first, then 2X, each tier in grant order; a replay
-- never adds twice. The paid Subscription and End Mesita days left with the
-- business plans (MESITA-5423). now() is the transaction's start, so every
-- expected end is exact.

begin;

create extension if not exists pgtap with schema public;

select plan(20);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000163000', 'mesita-163000-probe', 'active', 'ready', 'USD', 'Refill Stack'),
  ('00000000-0000-4000-8000-000000163001', 'mesita-163001-probe', 'archived', 'ready', 'USD', 'Refill Archived'),
  ('00000000-0000-4000-8000-000000163002', 'mesita-163002-probe', 'paused', 'ready', 'USD', 'Refill Disabled'),
  ('00000000-0000-4000-8000-000000163007', 'mesita-163007-probe', 'active', 'ready', 'USD', 'Refill Boundary');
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
  'Refill 2X for 30 days on a place with nothing running'
);

select is(
  (select boost_tier from public.places where id = '00000000-0000-4000-8000-000000163000'),
  1::smallint,
  'the Refill is live at once: Premier 2X'
);

select is(
  (select array[(r ->> 'ends_at_5x')::timestamptz, (r ->> 'ends_at_2x')::timestamptz]
     from (select premier_add_days('00000000-0000-4000-8000-000000163000', 2::smallint, 10, 'admin', 'probe@mesita.ai', 'a2') r) x),
  array[now() + interval '10 days', now() + interval '40 days'],
  '5X over a running 2X runs first; the 2X keeps its 30 days after it'
);

select ok(
  (select count(*) = 1 and min(starts_at) = now() + interval '10 days' and min(ends_at) = now() + interval '40 days'
     from public.place_manual_premier
    where place_id = '00000000-0000-4000-8000-000000163000' and request_id = 'a1'),
  'the running 2X row moves in place, never split: one row per request_id'
);

select is(
  (select boost_tier from public.places where id = '00000000-0000-4000-8000-000000163000'),
  2::smallint,
  'with 5X days running the place is Premier 5X'
);

select is(
  (premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 5, 'purchase', null, 'a3') ->> 'ends_at_2x')::timestamptz,
  now() + interval '45 days',
  'a bought 2X pack queues after the admin 2X'
);

select is(
  (select array[(r ->> 'ends_at_5x')::timestamptz, (r ->> 'ends_at_2x')::timestamptz]
     from (select premier_add_days('00000000-0000-4000-8000-000000163000', 2::smallint, 3, 'purchase', null, 'a4') r) x),
  array[now() + interval '13 days', now() + interval '48 days'],
  'a bought 5X queues after the first 5X and before every 2X'
);

select is(
  (select array_agg(request_id order by starts_at) from public.place_manual_premier
    where place_id = '00000000-0000-4000-8000-000000163000' and ends_at > now()),
  array['a2', 'a4', 'a1', 'a3'],
  'the chain: 5X rows in grant order, then 2X rows in grant order, back to back'
);

-- ━━━ Replay ━━━
select is(
  premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 30, 'admin', 'probe@mesita.ai', 'a1') ->> 'replayed',
  'true',
  'the same request_id again is answered replayed'
);

select is(
  (select count(*)::int from public.place_manual_premier where place_id = '00000000-0000-4000-8000-000000163000'),
  4,
  'a replay adds no row'
);

-- ━━━ Cap: 366 queued days (48 queued: 10 + 3 of 5X, 30 + 5 of 2X) ━━━
select is(
  premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 319, 'admin', 'probe@mesita.ai', 'a5') ->> 'code',
  'cap_reached',
  'more than 366 queued days is refused'
);

select is(
  premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 318, 'admin', 'probe@mesita.ai', 'a6') ->> 'result',
  'ok',
  'exactly 366 queued days is allowed'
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

-- ━━━ Boundary: the cron flips 5X → 2X when the 5X row ends ━━━
insert into public.place_manual_premier (place_id, tier, starts_at, ends_at, request_id) values
  ('00000000-0000-4000-8000-000000163007', 2, now() - interval '10 days', now(), 'b1'),
  ('00000000-0000-4000-8000-000000163007', 1, now(), now() + interval '5 days', 'b2');
update public.places set boost_tier = 2 where id = '00000000-0000-4000-8000-000000163007';
select place_boosts_recompute_due();

select is(
  (select boost_tier from public.places where id = '00000000-0000-4000-8000-000000163007'),
  1::smallint,
  'at the exact boundary the 5X row has ended and the 2X row runs: the cron flips 2 → 1'
);

select * from finish();

rollback;
