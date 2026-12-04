-- MESITA-5451 — a reservation's calls and change live in reservation_calls /
-- reservation_changes; reservation_write writes all three under one guard.

begin;

create extension if not exists pgtap with schema public;

select plan(8);

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a5451');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a5451');
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000015451', 'mesita-5451-probe', 'active', 'generating', 'MXN', 'Calls Probe');

select is(
  (public.reservation_insert_capped(
    '00000000-0000-4000-8000-0000000a5451',
    '00000000-0000-4000-8000-000000015451',
    '54510001',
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

select is(
  (select string_agg(kind || ':' || status, ',' order by kind) from public.reservation_calls c
     join public.reservation_tickets t on t.id = c.reservation_id
    where t.reference_code = '54510001'),
  'attempt:scheduled,callback:none,notice:none,reminder:idle',
  'a new reservation has its four calls, the booking call due'
);

select is(
  public.reservation_write(
    (select id from public.reservation_tickets where reference_code = '54510001'),
    '{"run_id": "00000000-0000-4000-8000-0000000b5451"}'::jsonb,
    '{"attempt": {"status": "running"}}'::jsonb,
    null,
    '[{"t": "attempt", "c": "status", "op": "eq", "v": "running"}]'::jsonb
  ),
  false,
  'a failed guard writes nothing'
);

select is(
  (select run_id from public.reservation_tickets where reference_code = '54510001'),
  null,
  'the ticket is untouched after a failed guard'
);

select is(
  public.reservation_write(
    (select id from public.reservation_tickets where reference_code = '54510001'),
    '{"run_id": "00000000-0000-4000-8000-0000000b5451"}'::jsonb,
    '{"attempt": {"status": "running", "note": "claimed"}}'::jsonb,
    null,
    '[{"t": "row", "c": "state", "op": "eq", "v": "pending"}, {"t": "attempt", "c": "status", "op": "neq", "v": "running"}]'::jsonb
  ),
  true,
  'the claim lands when its guards hold'
);

select is(
  (select c.status || '/' || c.note || '/' || t.run_id from public.reservation_calls c
     join public.reservation_tickets t on t.id = c.reservation_id
    where t.reference_code = '54510001' and c.kind = 'attempt'),
  'running/claimed/00000000-0000-4000-8000-0000000b5451',
  'the ticket and its call were written together'
);

select is(
  public.reservation_write(
    (select id from public.reservation_tickets where reference_code = '54510001'),
    null,
    null,
    '{"status": "proposed", "party_size": 4, "proposed_at": "2026-12-04T10:00:00Z"}'::jsonb,
    null
  ) and public.reservation_write(
    (select id from public.reservation_tickets where reference_code = '54510001'),
    null,
    null,
    '{"status": "proposed", "party_size": 3, "proposed_at": "2026-12-04T11:00:00Z"}'::jsonb,
    '[{"t": "change", "c": "status", "op": "eq", "v": "proposed"}]'::jsonb
  ),
  true,
  'a second proposal replaces the open one'
);

select is(
  (select string_agg(ch.status || ':' || ch.party_size, ',' order by ch.proposed_at) from public.reservation_changes ch
     join public.reservation_tickets t on t.id = ch.reservation_id
    where t.reference_code = '54510001'),
  'replaced:4,proposed:3',
  'every proposal is kept; the newest is open'
);

select * from finish();
rollback;
