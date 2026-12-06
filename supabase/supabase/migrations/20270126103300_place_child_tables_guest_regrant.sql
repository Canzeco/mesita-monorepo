-- MESITA-6244: guests can read place_google, place_foursquare and
-- place_enrichment again.
--
-- MESITA-6197 (20270126101400) made these three tables EF-only on the
-- belief that every Edge Function reads as the service role. The guest place
-- read does not: consumer-place-get reads with the anon client
-- (_shared/places/place-detail.ts → readPlaces), and readPlaces embeds the
-- three tables through PostgREST. So after MESITA-6243 restored the two
-- places columns, the read still answered 500 "permission denied for table
-- place_google" and the web's place and Offers pages kept crashing.
--
-- This is the rest of the rollback that migration names: the table grant and
-- the three visibility policies exactly as MESITA-5494 created them (a row
-- shows when its place is visible under places' own RLS). Re-locking waits
-- until guest reads move to the service role with explicit visibility.
--
-- Idempotent: a grant already held is a no-op, and each policy is dropped
-- before it is created.
--
-- Rollback: revoke select on public.place_google, public.place_foursquare,
--   public.place_enrichment from public, anon, authenticated; drop the three
--   <table>_select_public_visible policies (only after no anon read names them).

grant select on table public.place_google, public.place_foursquare, public.place_enrichment
  to anon, authenticated;

drop policy if exists place_google_select_public_visible on public.place_google;
create policy place_google_select_public_visible on public.place_google
  for select to anon, authenticated
  using (exists (select 1 from public.places u where u.id = place_google.place_id));

drop policy if exists place_foursquare_select_public_visible on public.place_foursquare;
create policy place_foursquare_select_public_visible on public.place_foursquare
  for select to anon, authenticated
  using (exists (select 1 from public.places u where u.id = place_foursquare.place_id));

drop policy if exists place_enrichment_select_public_visible on public.place_enrichment;
create policy place_enrichment_select_public_visible on public.place_enrichment
  for select to anon, authenticated
  using (exists (select 1 from public.places u where u.id = place_enrichment.place_id));

comment on table public.place_google is
  'MESITA-5494: a place''s Google data (1:1 with places). Guest-readable under RLS again since MESITA-6244: the guest place read embeds it.';
comment on table public.place_foursquare is
  'MESITA-5494: a place''s Foursquare data (1:1 with places). Guest-readable under RLS again since MESITA-6244: the guest place read embeds it.';
comment on table public.place_enrichment is
  'MESITA-5494: a place''s enrichment, embedding and visiting hours (1:1 with places). Guest-readable under RLS again since MESITA-6244: the guest place read embeds it.';
