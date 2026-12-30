-- MESITA-8065, MESITA-8202: Activity's bills. A caller that still sends
-- p_rewards gets the same bills with an empty `reward` (the visits card is
-- gone); no page loses a row and no money figure changes.
begin;

create extension if not exists pgtap with schema public;

select plan(7);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a7708'), ('00000000-0000-4000-8000-0000000b7708');
insert into public.consumers (id, full_name) values
  ('00000000-0000-4000-8000-0000000a7708', 'Ana Ruiz'), ('00000000-0000-4000-8000-0000000b7708', 'Beto Paz');
insert into public.places (id, slug, status, content_status, currency, timezone, name) values
  ('00000000-0000-4000-8000-000000017708', 'mesita-7708-visits', 'active', 'generating', 'MXN', 'America/Mexico_City', 'Visits Probe');

-- Ana: two bills on 10 June, one just before midnight (05:30Z on the 11th),
-- and a cancelled one on the 12th.
insert into public.pay_bills (id, consumer_id, place_id, livemode, status, bill_cents, tip_cents, created_at, paid_at, updated_at,
                              currency, quote, staff_key_hash, expires_at, tender, credit_cents, cash_cents, card_cents, ended_by) values
  ('00000000-0000-4000-8000-000000117708', '00000000-0000-4000-8000-0000000a7708', '00000000-0000-4000-8000-000000017708', false, 'paid', 10000, 0, '2026-06-10T20:00Z', '2026-06-10T20:00Z', '2026-06-10T20:00Z',
   'mxn', '{}'::jsonb, repeat('d', 64), '2026-06-13T00:00Z', 'cash', 0, 10000, 0, null),
  ('00000000-0000-4000-8000-000000127708', '00000000-0000-4000-8000-0000000a7708', '00000000-0000-4000-8000-000000017708', false, 'paid', 20000, 0, '2026-06-11T05:30Z', '2026-06-11T05:30Z', '2026-06-11T05:30Z',
   'mxn', '{}'::jsonb, repeat('d', 64), '2026-06-13T00:00Z', 'cash', 0, 20000, 0, null),
  ('00000000-0000-4000-8000-000000137708', '00000000-0000-4000-8000-0000000a7708', '00000000-0000-4000-8000-000000017708', false, 'cancelled', 30000, 0, '2026-06-12T20:00Z', null, '2026-06-12T20:05Z',
   'mxn', '{}'::jsonb, repeat('d', 64), '2026-06-13T00:00Z', null, null, null, null, 'guest');
create function pg_temp.page(p_rewards boolean, p_before jsonb default null, p_id uuid default null)
returns jsonb language sql as $$
  select public.place_monitor_list('00000000-0000-4000-8000-000000017708', false, 'visits', null, p_id, p_before, p_rewards)
$$;
create function pg_temp.ids(p jsonb) returns text language sql as $$
  select string_agg(substr(r ->> 'id', 31, 2), ',' order by n) from jsonb_array_elements(p -> 'rows') with ordinality x(r, n)
$$;

select is(pg_temp.ids(pg_temp.page(false)), '13,12,11', 'a client that does not ask gets the bills alone');
select ok(not (pg_temp.page(false) -> 'rows' -> 0 -> 'payload' ? 'reward'), 'and no reward key');
select is(pg_temp.ids(pg_temp.page(true)), '13,12,11', 'asked for, the same bills and no other row');
select is((select count(*)::integer from jsonb_array_elements(pg_temp.page(true) -> 'rows') r where r -> 'payload' -> 'reward' = 'null'::jsonb), 3,
  'each with an empty reward part');
select is(pg_temp.ids(pg_temp.page(true, '{"rank": 0, "at": "2026-06-11T05:30:00Z", "id": "00000000-0000-4000-8000-000000127708"}')), '11',
  'and the next page goes on from the last row');
select is((select sum(bill_cents)::integer from public.place_visit_rows('00000000-0000-4000-8000-000000017708', false)), 30000,
  'the money figures count the paid bills only');
select ok(
  not has_function_privilege('anon', 'public.place_monitor_list(uuid,boolean,text,text,uuid,jsonb,boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.place_monitor_list(uuid,boolean,text,text,uuid,jsonb,boolean)', 'execute'),
  'place_monitor_list is service-role only');

select * from finish();
rollback;
