-- MESITA-6202 — place_take_verification_send, one session: 3 sends per place
-- and 5 per guest over 24 hours, the guest's cap counted across places.
-- (Two sends for one guest at two places at once:
-- place_take_verification_send_concurrent.test.sql.)

begin;

create extension if not exists pgtap with schema public;

select plan(7);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000a6204'), ('00000000-0000-4000-8000-0000000b6204'),
  ('00000000-0000-4000-8000-0000000c6204'), ('00000000-0000-4000-8000-0000000d6204');
insert into public.consumers (id, first_name) values
  ('00000000-0000-4000-8000-0000000a6204', 'Ana'), ('00000000-0000-4000-8000-0000000b6204', 'Beto'),
  ('00000000-0000-4000-8000-0000000c6204', 'Cata'), ('00000000-0000-4000-8000-0000000d6204', 'Dani');
insert into public.places (id, slug, status, content_status, currency, name)
select ('00000000-0000-4000-8000-0000000' || n::text || '6204')::uuid, 'mesita-6204-p' || n, 'active', 'generating', 'MXN', 'Probe ' || n
  from generate_series(1, 6) n;

create function pg_temp.place(p_n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000' || p_n::text || '6204')::uuid; $$;

-- Ana asks at five different places: all five go through, the sixth is hers.
select is((select array_agg(public.place_take_verification_send(pg_temp.place(n), '00000000-0000-4000-8000-0000000a6204', 'sms') ->> 'code' order by n)
             from generate_series(1, 5) n),
  array['ok', 'ok', 'ok', 'ok', 'ok'], 'a guest takes five sends at five places');
select is(public.place_take_verification_send(pg_temp.place(6), '00000000-0000-4000-8000-0000000a6204', 'sms') ->> 'code', 'guest_limit',
  'the sixth, at a sixth place, is refused guest_limit');
select is((select count(*)::integer from public.place_verification_sends where consumer_id = '00000000-0000-4000-8000-0000000a6204'), 5,
  'the refused one recorded nothing');

-- Three other guests fill place 6; the fourth is refused place_limit.
select is((select array_agg(public.place_take_verification_send(pg_temp.place(6), g, 'whatsapp') ->> 'code' order by g)
             from unnest(array['00000000-0000-4000-8000-0000000b6204', '00000000-0000-4000-8000-0000000c6204',
                               '00000000-0000-4000-8000-0000000d6204']::uuid[]) g),
  array['ok', 'ok', 'ok'], 'a place takes three sends');
select is(public.place_take_verification_send(pg_temp.place(6), '00000000-0000-4000-8000-0000000a6204', 'call') ->> 'code', 'place_limit',
  'the fourth at a full place is refused place_limit, ahead of the guest''s own cap');

-- Sends older than 24 hours stop counting.
update public.place_verification_sends set sent_at = now() - interval '25 hours'
 where consumer_id = '00000000-0000-4000-8000-0000000a6204';
select is(public.place_take_verification_send(pg_temp.place(1), '00000000-0000-4000-8000-0000000a6204', 'sms') ->> 'code', 'ok',
  'sends past 24 hours no longer count against the guest');
select is((select count(*)::integer from public.place_verification_sends where consumer_id = '00000000-0000-4000-8000-0000000a6204'
             and sent_at > now() - interval '24 hours'), 1, 'and the new one is the only recent send');

select * from finish();
rollback;
