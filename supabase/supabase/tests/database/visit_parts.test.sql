-- MESITA-8065: one row a visit. A visit's card part sits on the first bill a
-- guest paid that day on the place's calendar, else on a row of its own; it
-- never moves between pages; a caller that does not ask sees the rows as they
-- were, and no money figure changes. (The join of MESITA-7739, back.)
begin;

create extension if not exists pgtap with schema public;

select plan(11);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a7708'), ('00000000-0000-4000-8000-0000000b7708');
insert into public.consumers (id, full_name) values
  ('00000000-0000-4000-8000-0000000a7708', 'Ana Ruiz'), ('00000000-0000-4000-8000-0000000b7708', 'Beto Paz');
insert into public.places (id, slug, status, content_status, currency, timezone, name) values
  ('00000000-0000-4000-8000-000000017708', 'mesita-7708-visits', 'active', 'generating', 'MXN', 'America/Mexico_City', 'Visits Probe');

-- Ana: two bills on 10 June, one just before midnight (05:30Z on the 11th),
-- and a scan on the 10th; a cancelled bill on the 12th, when she was scanned
-- too. Beto: scanned on the 10th at the instant of Ana's first bill, no bill.
insert into public.pay_bills (id, consumer_id, place_id, livemode, status, bill_cents, tip_cents, created_at, paid_at, updated_at,
                              currency, quote, staff_key_hash, expires_at, tender, credit_cents, cash_cents, card_cents, ended_by) values
  ('00000000-0000-4000-8000-000000117708', '00000000-0000-4000-8000-0000000a7708', '00000000-0000-4000-8000-000000017708', false, 'paid', 10000, 0, '2026-06-10T20:00Z', '2026-06-10T20:00Z', '2026-06-10T20:00Z',
   'mxn', '{}'::jsonb, repeat('d', 64), '2026-06-13T00:00Z', 'cash', 0, 10000, 0, null),
  ('00000000-0000-4000-8000-000000127708', '00000000-0000-4000-8000-0000000a7708', '00000000-0000-4000-8000-000000017708', false, 'paid', 20000, 0, '2026-06-11T05:30Z', '2026-06-11T05:30Z', '2026-06-11T05:30Z',
   'mxn', '{}'::jsonb, repeat('d', 64), '2026-06-13T00:00Z', 'cash', 0, 20000, 0, null),
  ('00000000-0000-4000-8000-000000137708', '00000000-0000-4000-8000-0000000a7708', '00000000-0000-4000-8000-000000017708', false, 'cancelled', 30000, 0, '2026-06-12T20:00Z', null, '2026-06-12T20:05Z',
   'mxn', '{}'::jsonb, repeat('d', 64), '2026-06-13T00:00Z', null, null, null, null, 'guest');
insert into public.place_visits (id, place_id, consumer_id, local_day, created_at) values
  ('00000000-0000-4000-8000-000000217708', '00000000-0000-4000-8000-000000017708', '00000000-0000-4000-8000-0000000a7708', '2026-06-10', '2026-06-10T19:00Z'),
  ('00000000-0000-4000-8000-000000227708', '00000000-0000-4000-8000-000000017708', '00000000-0000-4000-8000-0000000a7708', '2026-06-12', '2026-06-12T19:00Z'),
  ('00000000-0000-4000-8000-000000237708', '00000000-0000-4000-8000-000000017708', '00000000-0000-4000-8000-0000000b7708', '2026-06-10', '2026-06-10T20:00Z');
insert into public.reward_memberships (id, place_id, consumer_id, visits_to_fill, visits) values
  ('00000000-0000-4000-8000-000000317708', '00000000-0000-4000-8000-000000017708', '00000000-0000-4000-8000-0000000a7708', 7, 3),
  ('00000000-0000-4000-8000-000000327708', '00000000-0000-4000-8000-000000017708', '00000000-0000-4000-8000-0000000b7708', 7, 1);
insert into public.reward_events (membership_id, visit_id, place_id, consumer_id, kind, cycle, visits, local_day) values
  ('00000000-0000-4000-8000-000000317708', '00000000-0000-4000-8000-000000217708', '00000000-0000-4000-8000-000000017708', '00000000-0000-4000-8000-0000000a7708', 'visit', 1, 1, '2026-06-10'),
  ('00000000-0000-4000-8000-000000317708', '00000000-0000-4000-8000-000000227708', '00000000-0000-4000-8000-000000017708', '00000000-0000-4000-8000-0000000a7708', 'visit', 1, 2, '2026-06-12'),
  ('00000000-0000-4000-8000-000000327708', '00000000-0000-4000-8000-000000237708', '00000000-0000-4000-8000-000000017708', '00000000-0000-4000-8000-0000000b7708', 'visit', 1, 1, '2026-06-10');
-- Ana's story on the 12th: a second stamp on that visit.
insert into public.reward_events (membership_id, visit_id, place_id, consumer_id, kind, cycle, visits, local_day, story_ref) values
  ('00000000-0000-4000-8000-000000317708', '00000000-0000-4000-8000-000000227708', '00000000-0000-4000-8000-000000017708', '00000000-0000-4000-8000-0000000a7708', 'story', 1, 3, '2026-06-12', 'story-7708');

create function pg_temp.page(p_rewards boolean, p_before jsonb default null, p_id uuid default null)
returns jsonb language sql as $$
  select public.place_monitor_list('00000000-0000-4000-8000-000000017708', false, 'visits', null, p_id, p_before, p_rewards)
$$;
create function pg_temp.ids(p jsonb) returns text language sql as $$
  select string_agg(substr(r ->> 'id', 31, 2), ',' order by n) from jsonb_array_elements(p -> 'rows') with ordinality x(r, n)
$$;

select is(pg_temp.ids(pg_temp.page(false)), '13,12,11', 'a client that does not ask gets the bills alone');
select ok(not (pg_temp.page(false) -> 'rows' -> 0 -> 'payload' ? 'reward'), 'and no reward key');
select is(pg_temp.ids(pg_temp.page(true)), '13,22,12,23,11', 'asked for, a day with no paid bill gives a row of its own');
select is(pg_temp.page(true, null, '00000000-0000-4000-8000-000000117708') #> '{rows,0,payload,reward}',
  '{"full": false, "given": false, "story": false, "visits": 1, "visits_to_fill": 7}'::jsonb, 'the first bill paid that day carries the reward part');
select is(pg_temp.page(true, null, '00000000-0000-4000-8000-000000127708') #>> '{rows,0,payload,reward}', null,
  'the later bill of the same day, past midnight in UTC, does not');
select is(pg_temp.page(true, null, '00000000-0000-4000-8000-000000137708') #>> '{rows,0,payload,reward}', null,
  'a cancelled bill never carries it');
select is(pg_temp.page(true, null, '00000000-0000-4000-8000-000000227708') #> '{rows,0,payload}',
  '{"status": "reward", "ticket_status": null, "reward": {"full": false, "given": false, "story": true, "visits": 3, "visits_to_fill": 7}}'::jsonb,
  'a stamp with no paid bill is a row of its own, and a story counts on it');
select is(pg_temp.ids(pg_temp.page(true, '{"rank": 0, "at": "2026-06-10T20:00:00Z", "id": "00000000-0000-4000-8000-000000237708"}')), '11',
  'two rows at one instant split across a page edge and neither is lost');
select is(pg_temp.page(true, '{"rank": 0, "at": "2026-06-10T20:00:00Z", "id": "00000000-0000-4000-8000-000000237708"}') #>> '{rows,0,payload,reward,visits}', '1',
  'and the reward part stays on its bill on the later page');
select is((select sum(bill_cents)::integer from public.place_visit_rows('00000000-0000-4000-8000-000000017708', false)), 30000,
  'the money figures count the paid bills only');
select ok(
  not has_function_privilege('anon', 'public.place_monitor_list(uuid,boolean,text,text,uuid,jsonb,boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.place_monitor_list(uuid,boolean,text,text,uuid,jsonb,boolean)', 'execute'),
  'place_monitor_list is service-role only');

select * from finish();
rollback;
