-- MESITA-8121: the free test add on mesita.ai, for the moment (Pato,
-- 2026-12-28). A button under the paid one in the Add a place box adds the
-- place with no payment (_shared/places/free-test-add.ts).
--
--   · Turns the flag free_test_add on; every other flag stays as stored.
--   · Adds the limit free_test_adds_per_day: 20 in 24 hours for everyone
--     together, because the page is public and each place costs money to build.
--
-- Safe on live data and idempotent. Turn it off:
--   update public.app_config set feature_flags = feature_flags - 'free_test_add' where id = 1;

insert into public.app_limits (key, max, window_seconds) values
  ('free_test_adds_per_day', 20, 86400)
on conflict (key) do nothing;

update public.app_config
   set feature_flags = coalesce(feature_flags, '{}'::jsonb) || '{"free_test_add": true}'::jsonb
 where id = 1
   and (feature_flags -> 'free_test_add') is distinct from 'true'::jsonb;
