-- MESITA-6248: place_google, place_foursquare and place_enrichment are
-- Edge-Function-only again.
--
-- MESITA-6197 locked them, but the guest place read still embedded them
-- through the anon client, so production 500ed and MESITA-6244 reopened them.
-- MESITA-6247 (deployed) moved every guest read that embeds them to the
-- service role with an explicit visibility filter (readPlaces'
-- `guestVisible`: places_select_public_visible, status = 'active', applied by
-- hand). Checked in cloud: no SECURITY INVOKER function or view reads them.
--
-- So the three tables lock again: table SELECT revoked from anon and
-- authenticated, and their read policies dropped (RLS on and no policy is the
-- deliberate lockdown). The places column grants restored by MESITA-6243 stay.
--
-- Idempotent: a revoke of a privilege not held is a no-op, and the policies
-- drop with if exists.
--
-- Rollback: the body of 20270126103300_place_child_tables_guest_regrant.sql.

-- contract-drop-ok: main's functions read these tables through the service role only (MESITA-6247, deployed); no client reads them
revoke select on table public.place_google, public.place_foursquare, public.place_enrichment
  from public, anon, authenticated;

drop policy if exists place_google_select_public_visible on public.place_google;
drop policy if exists place_foursquare_select_public_visible on public.place_foursquare;
drop policy if exists place_enrichment_select_public_visible on public.place_enrichment;

comment on table public.place_google is
  'MESITA-5494: a place''s Google data (1:1 with places). EF-only since MESITA-6248: RLS on, no policy, no client grant; guest reads go through readPlaces guestVisible.';
comment on table public.place_foursquare is
  'MESITA-5494: a place''s Foursquare data (1:1 with places). EF-only since MESITA-6248: RLS on, no policy, no client grant; guest reads go through readPlaces guestVisible.';
comment on table public.place_enrichment is
  'MESITA-5494: a place''s enrichment, embedding and visiting hours (1:1 with places). EF-only since MESITA-6248: RLS on, no policy, no client grant; guest reads go through readPlaces guestVisible.';
