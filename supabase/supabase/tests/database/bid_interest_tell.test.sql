-- MESITA-7598 — the guests who asked for bids are told once. bid_interest_tell
-- writes one bids_open row per guest not yet told and stamps told_at; a
-- second run tells nobody, and a guest who already has the row is stamped
-- without a second one.

begin;

create extension if not exists pgtap with schema public;

select plan(9);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a7598'), ('00000000-0000-4000-8000-0000000b7598'),
  ('00000000-0000-4000-8000-0000000c7598');
insert into public.consumers (id) values
  ('00000000-0000-4000-8000-0000000a7598'), ('00000000-0000-4000-8000-0000000b7598'),
  ('00000000-0000-4000-8000-0000000c7598');
insert into public.bid_interest (consumer_id) values
  ('00000000-0000-4000-8000-0000000a7598'), ('00000000-0000-4000-8000-0000000b7598'),
  ('00000000-0000-4000-8000-0000000c7598');
-- Guest c already has the row (a run that died after writing it).
insert into public.consumer_notifications (consumer_id, kind, payload)
values ('00000000-0000-4000-8000-0000000c7598', 'bids_open', '{"key":"00000000-0000-4000-8000-0000000c7598"}');

select ok(
  not has_function_privilege('anon', 'public.bid_interest_tell(integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.bid_interest_tell(integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.bid_interest_tell(integer)', 'EXECUTE'),
  'only the service role tells');

select is((select count(*)::int from public.bid_interest_tell(0)), 0, 'a limit of 0 tells nobody');
select is((select count(*)::int from public.bid_interest where told_at is not null), 0, '... and stamps nobody');

create temp table first_run as select * from public.bid_interest_tell(500);

select is((select count(*)::int from first_run), 2, 'the first run returns the two guests without a row');
select is((select count(*)::int from public.bid_interest where told_at is null), 0, 'every guest is stamped told');
select is(
  (select count(*)::int from public.consumer_notifications
    where kind = 'bids_open' and consumer_id in ('00000000-0000-4000-8000-0000000a7598', '00000000-0000-4000-8000-0000000b7598', '00000000-0000-4000-8000-0000000c7598')),
  3, 'one bids_open row per guest, the old one kept');
select ok(
  (select bool_and(n.id = f.notification_id) from first_run f
     join public.consumer_notifications n on n.consumer_id = f.guest_id and n.kind = 'bids_open'),
  'each returned row is the guest''s bids_open row');

select is((select count(*)::int from public.bid_interest_tell(500)), 0, 'a second run tells nobody');

select throws_ok(
  $$insert into public.consumer_notifications (consumer_id, kind, payload)
    values ('00000000-0000-4000-8000-0000000a7598', 'bids_open', '{}')$$,
  '23505', null, 'a second bids_open row for one guest is refused');

select * from finish();
rollback;
