-- MESITA-5890 — a reschedule is one compare-and-swap through
-- reservation_write (_shared/reservations/reservation-reschedule.ts,
-- writeRescheduled): the booking call's log (reservation_calls.log, a jsonb
-- eq), the status, and the day's reschedule count with its day. Two
-- reschedules that read the same ticket cannot both land, so they cannot both
-- spend the last reschedule of the day.

begin;

create extension if not exists pgtap with schema public;

select plan(7);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5890');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5890');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015890', 'mesita-5890-probe', 'active', 'generating', 'MXN', 'Reschedule Probe');

select is(
  (public.reservation_insert_capped(
    '00000000-0000-4000-8000-0000000a5890',
    '00000000-0000-4000-8000-000000015890',
    '58900001',
    now() + interval '2 days',
    2, null, 'call', 'app', 'Ada', 'Lovelace',
    null, 30, 'any',
    now() - interval '1 day',
    null,
    now() - interval '4 hours'
  )->>'ok')::boolean,
  true,
  'a new reservation inserts'
);

-- One booking call in the log.
select is(
  public.reservation_write(
    (select id from public.reservations where reference_code = '58900001'),
    null,
    '{"attempt": {"log": [{"n": 1, "conversation_id": "conv-5890", "result": "no_answer"}]}}'::jsonb,
    null,
    null
  ),
  true,
  'the booking log holds one call'
);

-- The log as an Edge Function read it back: the same call, its keys in
-- another order. jsonb equality is by value, so the guard holds.
select is(
  public.reservation_write(
    (select id from public.reservations where reference_code = '58900001'),
    '{"reschedules_today": 1, "reschedules_day": "2026-12-05"}'::jsonb,
    null,
    null,
    '[{"t": "attempt", "c": "log", "op": "eq", "v": [{"result": "no_answer", "n": 1, "conversation_id": "conv-5890"}]},
      {"t": "row", "c": "status", "op": "eq", "v": "pending"},
      {"t": "row", "c": "reschedules_today", "op": "eq", "v": 0},
      {"t": "row", "c": "reschedules_day", "op": "eq", "v": null}]'::jsonb
  ),
  true,
  'the first reschedule lands: the log, the status and the count are as it read them'
);

-- The second reschedule read the same ticket: same log, same status, the old
-- count. Only the count tells it that the first one landed.
select is(
  public.reservation_write(
    (select id from public.reservations where reference_code = '58900001'),
    '{"reschedules_today": 1, "reschedules_day": "2026-12-05"}'::jsonb,
    null,
    null,
    '[{"t": "attempt", "c": "log", "op": "eq", "v": [{"n": 1, "conversation_id": "conv-5890", "result": "no_answer"}]},
      {"t": "row", "c": "status", "op": "eq", "v": "pending"},
      {"t": "row", "c": "reschedules_today", "op": "eq", "v": 0},
      {"t": "row", "c": "reschedules_day", "op": "eq", "v": null}]'::jsonb
  ),
  false,
  'a second reschedule on the same read is refused by the count'
);

select is(
  (select reschedules_today || '/' || reschedules_day from public.reservations where reference_code = '58900001'),
  '1/2026-12-05',
  'the ticket counts one reschedule'
);

-- A date column compares as its ISO day.
select is(
  public.reservation_write(
    (select id from public.reservations where reference_code = '58900001'),
    '{"reschedules_today": 2, "reschedules_day": "2026-12-05"}'::jsonb,
    null,
    null,
    '[{"t": "row", "c": "reschedules_today", "op": "eq", "v": 1},
      {"t": "row", "c": "reschedules_day", "op": "eq", "v": "2026-12-05"}]'::jsonb
  ),
  true,
  'the next reschedule, reading the new count and its day, lands'
);

-- A log that changed (a call result landed) fails the guard.
select is(
  public.reservation_write(
    (select id from public.reservations where reference_code = '58900001'),
    '{"reschedules_today": 3, "reschedules_day": "2026-12-05"}'::jsonb,
    null,
    null,
    '[{"t": "attempt", "c": "log", "op": "eq", "v": [{"n": 1, "conversation_id": "conv-5890", "result": "ringing"}]},
      {"t": "row", "c": "reschedules_today", "op": "eq", "v": 2}]'::jsonb
  ),
  false,
  'a log that differs in one value fails the guard'
);

select * from finish();
rollback;
