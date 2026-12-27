-- MESITA-8041 — a place's notification to its card holders. Pins the unwanted
-- writes: only holders who have not left get a row, a repeat of one send
-- writes nothing, and a place whose card is off, a place with no holder and
-- bad words write nothing at all.
begin;
create extension if not exists pgtap with schema public;
select plan(17);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000018041', 'mesita-8041-a', 'active', 'generating', 'MXN', 'Notice Place'),
  ('00000000-0000-4000-8000-000000028041', 'mesita-8041-b', 'active', 'generating', 'MXN', 'Empty Place');
insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a8041'), ('00000000-0000-4000-8000-0000000b8041'), ('00000000-0000-4000-8000-0000000c8041');
insert into public.consumers (id, first_name) values
  ('00000000-0000-4000-8000-0000000a8041', 'Holder'),
  ('00000000-0000-4000-8000-0000000b8041', 'Left'),
  ('00000000-0000-4000-8000-0000000c8041', 'Stranger');

create function pg_temp.rows(p_consumer uuid) returns integer language sql as $$
  select count(*)::integer from public.consumer_notifications where kind = 'place_notice' and consumer_id = p_consumer;
$$;
create function pg_temp.send(p_id uuid, p_place uuid, p_body text) returns text language sql as $$
  select public.place_notice_send(p_id, p_place, null, p_body)->>'outcome';
$$;

select ok(
  (select relrowsecurity from pg_class where oid = 'public.place_notices'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'place_notices')
    and not has_table_privilege('anon', 'public.place_notices', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_notices', 'SELECT'),
  'place_notices has RLS on, no policy, and no app reads it');
select ok(
  not has_function_privilege('anon', 'public.place_notice_send(uuid, uuid, uuid, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_notice_send(uuid, uuid, uuid, text)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.place_notice_send(uuid, uuid, uuid, text)', 'EXECUTE'),
  'only the service role sends');

-- ── A place whose card is not running, and one with no holder ──────────────
select is(pg_temp.send('00000000-0000-4000-8000-000000118041', '00000000-0000-4000-8000-000000018041', 'Hello'), 'off', 'a place with no card sends nothing');
select is(public.reward_settings_save('00000000-0000-4000-8000-000000018041', 7, true, null, true, null)->>'outcome', 'saved', 'the card goes on');
select is(pg_temp.send('00000000-0000-4000-8000-000000118041', '00000000-0000-4000-8000-000000018041', 'Hello'), 'no_holders', 'a card nobody holds sends nothing');

select is(public.reward_join('00000000-0000-4000-8000-000000018041', '00000000-0000-4000-8000-0000000a8041')->>'outcome', 'joined', 'one guest takes the card');
select is(public.reward_join('00000000-0000-4000-8000-000000018041', '00000000-0000-4000-8000-0000000b8041')->>'outcome', 'joined', 'another takes it');
select is(public.reward_leave('00000000-0000-4000-8000-000000018041', '00000000-0000-4000-8000-0000000b8041')->>'outcome', 'left', 'and leaves');

-- ── The words ──────────────────────────────────────────────────────────────
select is(pg_temp.send('00000000-0000-4000-8000-000000118041', '00000000-0000-4000-8000-000000018041', '   '), 'bad_text', 'empty words send nothing');
select is(pg_temp.send('00000000-0000-4000-8000-000000118041', '00000000-0000-4000-8000-000000018041', repeat('a', 161)), 'bad_text', 'and so do more than 160 characters');
select is((select count(*)::integer from public.place_notices), 0, 'nothing was stored so far');

-- ── The send ───────────────────────────────────────────────────────────────
select is(
  public.place_notice_send('00000000-0000-4000-8000-000000118041', '00000000-0000-4000-8000-000000018041', null, '  Live music   tonight ') - 'created_at',
  jsonb_build_object('outcome', 'sent', 'id', '00000000-0000-4000-8000-000000118041', 'recipients', 1),
  'the send goes to the one holder');
select is(
  (select payload - 'key' from public.consumer_notifications where kind = 'place_notice' and consumer_id = '00000000-0000-4000-8000-0000000a8041'),
  jsonb_build_object('place_id', '00000000-0000-4000-8000-000000018041', 'place_name', 'Notice Place', 'body', 'Live music tonight'),
  'the holder gets the words, tidied, with the place');
select is(pg_temp.rows('00000000-0000-4000-8000-0000000b8041') + pg_temp.rows('00000000-0000-4000-8000-0000000c8041'), 0,
  'the guest who left and the stranger get nothing');

-- ── A repeat of the same send ──────────────────────────────────────────────
select is(pg_temp.send('00000000-0000-4000-8000-000000118041', '00000000-0000-4000-8000-000000018041', 'Other words'), 'sent', 'the same send again answers the first');
select is(pg_temp.rows('00000000-0000-4000-8000-0000000a8041'), 1, 'and writes no second row');
select is(pg_temp.send('00000000-0000-4000-8000-000000118041', '00000000-0000-4000-8000-000000028041', 'Hello'), 'bad_request', 'a send''s id belongs to its place');

select * from finish();
rollback;
