-- seed.sql — applied by `supabase db reset` after every migration.
-- Idempotent: safe to re-run.
--
-- A place is a `places` row; its four 1:1 rows (place_google,
-- place_foursquare, place_enrichment, place_settings) are created with it by
-- the places_children_init trigger (MESITA-5494).

insert into public.places (slug, name, category, price_level, status, content_status, closes_at, is_test_place)
select
  'casa-luminar-seed', 'Casa Luminar (seed)', 'mediterranean_restaurant', 3, 'active', 'ready', '02:00', true
where not exists (
  select 1 from public.places where slug = 'casa-luminar-seed'
);

-- MESITA-6460: the Stripe test harness's fixtures (Docs › Discovery ›
-- The Stripe catalog and its test harness): one test place and one payer,
-- fixed ids, so every harness command and SQL read names the same rows.
insert into public.places (slug, name, category, price_level, status, content_status, closes_at, is_test_place)
select
  'stripe-harness-seed', 'Stripe Harness (seed)', 'restaurant', 2, 'active', 'ready', '23:00', true
where not exists (
  select 1 from public.places where slug = 'stripe-harness-seed'
);

insert into auth.users (id, email)
values ('00000000-0000-4000-8000-0000000064a0', 'stripe-harness-payer@mesita.test')
on conflict (id) do nothing;
