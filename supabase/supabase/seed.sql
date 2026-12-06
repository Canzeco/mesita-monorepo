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
