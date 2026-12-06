-- MESITA-6197 — the public key reads public columns only.
--
-- MESITA-5494 split a place into five tables and granted table-wide SELECT on
-- place_google, place_foursquare and place_enrichment to anon and
-- authenticated, because two public views (profiles, place_profiles) read
-- them. Those views are gone and no client reads the tables: the apps call
-- Edge Functions (root CLAUDE.md), and every Edge Function reads as the
-- service role. What stayed was an open door: anyone holding the public key
-- could page through every place's embedding, enrichment internals, Google
-- reviews and Foursquare details straight from PostgREST, and read
-- places.request_count and places.boost_tier (the Premier tier a place pays
-- for, and the demand counter).
--
-- Now the three tables are EF-only like the payment tables: table SELECT
-- revoked from anon and authenticated, and their read policies dropped (RLS
-- on and no policy is the deliberate lockdown). On places the column grants
-- stay for everything a guest screen reads; request_count and boost_tier
-- leave them. The service role keeps everything.
--
-- Idempotent: a revoke of a privilege not held is a no-op, and the policies
-- drop with if exists.
--
-- Rollback: grant select on public.place_google, public.place_foursquare,
--   public.place_enrichment to anon, authenticated; re-create the three
--   <table>_select_public_visible policies (using exists (select 1 from
--   public.places u where u.id = <table>.place_id)); grant select
--   (request_count, boost_tier) on public.places to anon, authenticated.

-- contract-drop-ok: no client and no main function reads these tables or columns with the public key; every reader is an Edge Function on the service role, and the two views that did are dropped
revoke select on table public.place_google, public.place_foursquare, public.place_enrichment
  from public, anon, authenticated;

drop policy if exists place_google_select_public_visible on public.place_google;
drop policy if exists place_foursquare_select_public_visible on public.place_foursquare;
drop policy if exists place_enrichment_select_public_visible on public.place_enrichment;

-- contract-drop-ok: the apps read the Premier tier and the request count through Edge Functions (service role), never the public key
revoke select (request_count, boost_tier) on public.places from public, anon, authenticated;

comment on table public.place_google is
  'MESITA-5494: a place''s Google data (1:1 with places). EF-only since MESITA-6197: RLS on, no policy, no client grant.';
comment on table public.place_foursquare is
  'MESITA-5494: a place''s Foursquare data (1:1 with places). EF-only since MESITA-6197: RLS on, no policy, no client grant.';
comment on table public.place_enrichment is
  'MESITA-5494: a place''s enrichment, embedding and visiting hours (1:1 with places). EF-only since MESITA-6197: RLS on, no policy, no client grant.';
