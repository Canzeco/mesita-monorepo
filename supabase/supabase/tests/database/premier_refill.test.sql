-- MESITA-3163 — Premier Refill (the guest Upgrade days): premier_add_days.
-- Money: days stack 5X first, then 2X, each tier in grant order; a replay
-- never adds twice. MESITA-5677: Pro to Max is priced for the time left and
-- applied in place (no end moves, once per request id), and one renewal
-- queues behind a running year. The paid Subscription and End Mesita days left with the
-- business plans (MESITA-5423). now() is the transaction's start, so every
-- expected end is exact.

begin;

create extension if not exists pgtap with schema public;

select plan(47);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000163000', 'mesita-163000-probe', 'active', 'ready', 'USD', 'Refill Stack'),
  ('00000000-0000-4000-8000-000000163001', 'mesita-163001-probe', 'archived', 'ready', 'USD', 'Refill Archived'),
  ('00000000-0000-4000-8000-000000163002', 'mesita-163002-probe', 'paused', 'ready', 'USD', 'Refill Disabled'),
  ('00000000-0000-4000-8000-000000163007', 'mesita-163007-probe', 'active', 'ready', 'USD', 'Refill Boundary'),
  ('00000000-0000-4000-8000-000000163010', 'mesita-163010-probe', 'active', 'ready', 'USD', 'Upgrade 200'),
  ('00000000-0000-4000-8000-000000163011', 'mesita-163011-probe', 'active', 'ready', 'USD', 'Upgrade Renewed'),
  ('00000000-0000-4000-8000-000000163012', 'mesita-163012-probe', 'active', 'ready', 'USD', 'Upgrade Bounds'),
  ('00000000-0000-4000-8000-000000163013', 'mesita-163013-probe', 'active', 'ready', 'USD', 'Upgrade Max Only');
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
  (select premier_tier from public.places where id = '00000000-0000-4000-8000-000000163000'),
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
  (select premier_tier from public.places where id = '00000000-0000-4000-8000-000000163000'),
  2::smallint,
  'with 5X days running the place is Premier 5X'
);

select is(
  (premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 5, 'admin', 'probe@mesita.ai', 'a3') ->> 'ends_at_2x')::timestamptz,
  now() + interval '45 days',
  'a hand-given 2X pack queues after the admin 2X'
);

select is(
  premier_add_days('00000000-0000-4000-8000-000000163000', 1::smallint, 5, 'purchase', null, 'a3p') ->> 'code',
  'downgrade',
  'MESITA-5893: a bought 2X while 5X days are left is refused downgrade: a paid Pro never queues behind Max'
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

-- ━━━ Cap: 731 queued days, a year and one renewal (48 queued: 10 + 3 of 5X, 30 + 5 of 2X) ━━━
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

-- ━━━ Boundary: the cron flips 5X → 2X when the 5X row ends ━━━
insert into public.place_manual_premier (place_id, tier, starts_at, ends_at, request_id) values
  ('00000000-0000-4000-8000-000000163007', 2, now() - interval '10 days', now(), 'b1'),
  ('00000000-0000-4000-8000-000000163007', 1, now(), now() + interval '5 days', 'b2');
update public.places set premier_tier = 2 where id = '00000000-0000-4000-8000-000000163007';
select place_premiers_recompute_due();

select is(
  (select premier_tier from public.places where id = '00000000-0000-4000-8000-000000163007'),
  1::smallint,
  'at the exact boundary the 5X row has ended and the 2X row runs: the cron flips 2 → 1'
);

-- ━━━ MESITA-5677 — Pro to Max for the difference ━━━
select ok(
  not has_function_privilege('anon', 'public.premier_upgrade_quote(uuid, integer, integer)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.premier_upgrade_quote(uuid, integer, integer)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.premier_upgrade_apply(uuid, text, integer)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.premier_upgrade_apply(uuid, text, integer)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.premier_upgrade_quote(uuid, integer, integer)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.premier_upgrade_apply(uuid, text, integer)', 'EXECUTE'),
  'the upgrade quote and the upgrade writer are service-role only'
);

select is(
  premier_add_days('00000000-0000-4000-8000-000000163010', 1::smallint, 200, 'purchase', null, 'u1') ->> 'result',
  'ok',
  'no plan to Pro: 200 Pro days on a place with nothing'
);

select is(
  premier_upgrade_quote('00000000-0000-4000-8000-000000163010', 9900, 99900),
  jsonb_build_object('result', 'ok', 'days_left', 200, 'ends_at', now() + interval '200 days', 'amount_cents', 49315),
  '200 Pro days left are quoted (99900 - 9900) x 200 / 365 = 49315 cents, and the end date is the current one'
);

select ok(
  (select r ->> 'result' = 'ok' and r ->> 'replayed' = 'false' and r ->> 'ends_at_2x' is null
          and (r ->> 'ends_at_5x')::timestamptz = now() + interval '200 days'
     from (select premier_upgrade_apply('00000000-0000-4000-8000-000000163010', 'up1', 200) r) x),
  'the upgrade is applied: no Pro days are left and Max ends when Pro did'
);

select ok(
  (select count(*) = 1 and min(tier) = 2 and min(starts_at) = now() and min(ends_at) = now() + interval '200 days'
          and min(upgraded_at) = now() and min(upgrade_request_id) = 'up1' and min(request_id) = 'u1'
     from public.place_manual_premier where place_id = '00000000-0000-4000-8000-000000163010'),
  'the Pro row became Max in place: same row, same start, same end'
);

select is(
  (select premier_tier from public.places where id = '00000000-0000-4000-8000-000000163010'),
  2::smallint,
  'the place is Max at once'
);

select is(
  premier_upgrade_apply('00000000-0000-4000-8000-000000163010', 'up1', 200) ->> 'replayed',
  'true',
  'the same request id again is answered replayed'
);

select is(
  premier_upgrade_apply('00000000-0000-4000-8000-000000163010', 'up2', 200) ->> 'code',
  'no_pro',
  'a second upgrade paid at the same time finds no Pro days and is refused'
);

select ok(
  (select count(*) = 1 and min(tier) = 2 and min(ends_at) = now() + interval '200 days'
          and min(upgrade_request_id) = 'up1'
     from public.place_manual_premier where place_id = '00000000-0000-4000-8000-000000163010'),
  'neither the replay nor the refused upgrade changed anything'
);

select is(
  premier_upgrade_quote('00000000-0000-4000-8000-000000163010', 9900, 99900) ->> 'code',
  'no_pro',
  'a place with no Pro days has no upgrade to quote'
);

-- ━━━ A renewal queues behind the running year; then both are upgraded ━━━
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

select is(
  premier_upgrade_quote('00000000-0000-4000-8000-000000163011', 9900, 99900),
  jsonb_build_object('result', 'ok', 'days_left', 665, 'ends_at', now() + interval '665 days', 'amount_cents', 163973),
  'the running year and its renewal are quoted together: 90000 x 665 / 365 = 163973 cents'
);

select ok(
  (select r ->> 'code' = 'quote_stale'
     from (select premier_upgrade_apply('00000000-0000-4000-8000-000000163011', 'up3s', 300) r) x)
  and (select count(*) = 2 and max(tier) = 1
         from public.place_manual_premier where place_id = '00000000-0000-4000-8000-000000163011'),
  'an upgrade paid for 300 Pro days is refused quote_stale once a renewal made it 665, and nothing moves'
);

select is(
  (premier_upgrade_apply('00000000-0000-4000-8000-000000163011', 'up3', 665) ->> 'ends_at_5x')::timestamptz,
  now() + interval '665 days',
  'both Pro rows become Max until the same instant'
);

select ok(
  (select count(*) = 1 and min(tier) = 2 and min(starts_at) = now() - interval '65 days'
          and min(ends_at) = now() + interval '300 days'
     from public.place_manual_premier
    where place_id = '00000000-0000-4000-8000-000000163011' and request_id = 'v1')
  and
  (select count(*) = 1 and min(tier) = 2 and min(starts_at) = now() + interval '300 days'
          and min(ends_at) = now() + interval '665 days'
     from public.place_manual_premier
    where place_id = '00000000-0000-4000-8000-000000163011' and request_id = 'v2'),
  'the running row keeps its start and end, the queued row too'
);

select is(
  (select premier_tier from public.places where id = '00000000-0000-4000-8000-000000163011'),
  2::smallint,
  'the renewed place is Max at once'
);

-- ━━━ The amount: never above the full difference, never below 50 cents ━━━
select premier_add_days('00000000-0000-4000-8000-000000163012', 1::smallint, 366, 'purchase', null, 'w1');

select is(
  (premier_upgrade_quote('00000000-0000-4000-8000-000000163012', 9900, 99900) ->> 'amount_cents')::int,
  90000,
  'one pack of 366 days is quoted the full difference, not 90247'
);

select is(
  (premier_upgrade_quote('00000000-0000-4000-8000-000000163012', 100, 101) ->> 'amount_cents')::int,
  50,
  'the quote is never below the minimum charge'
);

select throws_ok(
  $$select premier_upgrade_quote('00000000-0000-4000-8000-000000163012', 99900, 9900)$$,
  '22023', null,
  'prices that are not 0 < Pro < Max are a caller error'
);

select is(
  premier_upgrade_quote('00000000-0000-4000-8000-00000000ffff', 9900, 99900) ->> 'code',
  'not_found',
  'an unknown place has no quote'
);

select is(
  premier_upgrade_apply('00000000-0000-4000-8000-000000163001', 'up4', 365) ->> 'code',
  'archived',
  'an archived place is not upgraded'
);

-- ━━━ No plan to Max; a place with only Max days has nothing to upgrade ━━━
select is(
  premier_add_days('00000000-0000-4000-8000-000000163013', 2::smallint, 365, 'purchase', null, 'x1') ->> 'result',
  'ok',
  'no plan to Max: a Max pack on a place with nothing'
);

select is(
  premier_upgrade_apply('00000000-0000-4000-8000-000000163013', 'up5', 365) ->> 'code',
  'no_pro',
  'a place with only Max days has nothing to upgrade'
);

-- ━━━ The level is what the cron derives ━━━
select place_premiers_recompute_due();

select is(
  (select array_agg(premier_tier order by id) from public.places
    where id in ('00000000-0000-4000-8000-000000163010', '00000000-0000-4000-8000-000000163011',
                 '00000000-0000-4000-8000-000000163012', '00000000-0000-4000-8000-000000163013')),
  array[2, 2, 1, 2]::smallint[],
  'after the cron the levels are the same: upgraded places Max, the Pro place Pro, the Max place Max'
);

select * from finish();

rollback;
