-- MESITA-7706 — the phones holding an Apple Wallet pass: no client reads or
-- writes them, a phone removes only its own registration, a registration
-- remembers the card's code epoch, and a card keeps ten phones.
begin;
create extension if not exists pgtap with schema public;
select plan(21);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000017706', 'mesita-7706-a', 'active', 'generating', 'MXN', 'Pass Place');
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a7706'), ('00000000-0000-4000-8000-0000000b7706');
insert into public.consumers (id, first_name) values
  ('00000000-0000-4000-8000-0000000a7706', 'Ana'), ('00000000-0000-4000-8000-0000000b7706', 'Beto');
insert into public.reward_memberships (id, place_id, consumer_id, visits_to_fill) values
  ('00000000-0000-4000-8000-0000000c7706', '00000000-0000-4000-8000-000000017706', '00000000-0000-4000-8000-0000000a7706', 8),
  ('00000000-0000-4000-8000-0000000d7706', '00000000-0000-4000-8000-000000017706', '00000000-0000-4000-8000-0000000b7706', 8);

create function pg_temp.held(p_device text, p_card uuid) returns integer language sql as $$
  select count(*)::integer from public.reward_pass_devices
   where (p_device is null or device_id = p_device) and (p_card is null or membership_id = p_card);
$$;

-- ── The lockdown ───────────────────────────────────────────────────────────
select ok((select relrowsecurity from pg_class where oid = 'public.reward_pass_devices'::regclass), 'RLS is on');
select is((select count(*)::integer from pg_policies where schemaname = 'public' and tablename = 'reward_pass_devices'), 0, 'and no policy opens it');
select ok(
  not exists (
    select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
     where has_table_privilege(r, 'public.reward_pass_devices', p)),
  'no client role reads or writes the table');
select ok(has_table_privilege('service_role', 'public.reward_pass_devices', 'SELECT'), 'the service role reads it');
select ok(not has_function_privilege('anon', 'public.reward_pass_device_register(text, uuid, text)', 'execute'), 'anon cannot register a phone');
select ok(not has_function_privilege('authenticated', 'public.reward_pass_device_register(text, uuid, text)', 'execute'), 'a signed-in client cannot either');
select ok(not has_function_privilege('anon', 'public.reward_pass_device_unregister(text, uuid)', 'execute'), 'anon cannot remove a phone');
select ok(not has_function_privilege('authenticated', 'public.reward_pass_device_unregister(text, uuid)', 'execute'), 'a signed-in client cannot either');
select is(
  (select count(*)::integer from information_schema.columns
    where table_schema = 'public' and table_name = 'reward_pass_devices' and column_name ~ 'token' and column_name <> 'push_token'),
  0, 'the pass''s auth token has no column: it is never stored');

-- ── Registering ────────────────────────────────────────────────────────────
select is(public.reward_pass_device_register('device-aaaaaaaa', '00000000-0000-4000-8000-0000000c7706', 'aaaaaaaaaaaaaaaa'), 'created', 'a phone registers for a card');
select is(public.reward_pass_device_register('device-aaaaaaaa', '00000000-0000-4000-8000-0000000c7706', 'aaaaaaaaaaaaaaab'), 'kept', 'registering again keeps the one row');
select is((select push_token from public.reward_pass_devices where device_id = 'device-aaaaaaaa'), 'aaaaaaaaaaaaaaab', 'with the newer push token');
select is(public.reward_pass_device_register('device-aaaaaaaa', '00000000-0000-4000-8000-0000000e7706', 'aaaaaaaaaaaaaaaa'), 'no_card', 'a card that is not there takes no phone');
select throws_ok(
  $$ select public.reward_pass_device_register('device-aaaaaaaa', '00000000-0000-4000-8000-0000000c7706', 'not hex; drop') $$,
  '23514', null, 'a push token that is not one is refused');

-- The epoch a registration was made under stays on the row, so a pass made
-- before the card's code was ended can be told apart.
update public.reward_memberships set code_epoch = code_epoch + 1 where id = '00000000-0000-4000-8000-0000000c7706';
select is(
  (select d.code_epoch < m.code_epoch from public.reward_pass_devices d join public.reward_memberships m on m.id = d.membership_id
    where d.device_id = 'device-aaaaaaaa'),
  true, 'ending a card''s code leaves its old registrations behind the card');

-- ── A phone removes only its own registration ──────────────────────────────
select public.reward_pass_device_register('device-aaaaaaaa', '00000000-0000-4000-8000-0000000d7706', 'aaaaaaaaaaaaaaaa');
select public.reward_pass_device_register('device-bbbbbbbb', '00000000-0000-4000-8000-0000000c7706', 'bbbbbbbbbbbbbbbb');
select ok(public.reward_pass_device_unregister('device-aaaaaaaa', '00000000-0000-4000-8000-0000000c7706'), 'a phone removes its registration for one card');
select is(pg_temp.held('device-aaaaaaaa', '00000000-0000-4000-8000-0000000d7706'), 1, 'its registration for another card stays');
select is(pg_temp.held('device-bbbbbbbb', '00000000-0000-4000-8000-0000000c7706'), 1, 'and another phone''s registration for the same card stays');
select ok(not public.reward_pass_device_unregister('device-aaaaaaaa', '00000000-0000-4000-8000-0000000c7706'), 'removing it twice removes nothing more');

-- ── Ten phones a card ──────────────────────────────────────────────────────
select public.reward_pass_device_register('device-many-' || lpad(n::text, 4, '0'), '00000000-0000-4000-8000-0000000c7706', 'cccccccccccccccc')
  from generate_series(1, 12) n;
select is(pg_temp.held(null, '00000000-0000-4000-8000-0000000c7706'), 10, 'a card keeps its ten newest phones');

-- ── The card goes, its phones go ───────────────────────────────────────────
delete from public.reward_memberships where id = '00000000-0000-4000-8000-0000000d7706';
select is(pg_temp.held(null, '00000000-0000-4000-8000-0000000d7706'), 0, 'a deleted card takes its registrations with it');

select * from finish();
rollback;
