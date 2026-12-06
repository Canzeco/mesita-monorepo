-- MESITA-6243: guests can read places.boost_tier and places.request_count again.
--
-- MESITA-6197 (20270126101500…) revoked SELECT on these two columns from
-- anon and authenticated. Every guest-facing place read still names them:
-- consumer-place-get reads places with the anon client and the column list
-- from _shared/places/place-columns.ts (COLUMNS carries both). Postgres
-- refuses a select that names one revoked column in full, so the place read
-- answered 500 "permission denied for table places" and the web's Offers
-- page crashed (React #441) from 07:50 UTC on 2026-12-06.
--
-- Both values are public by design: the Premier mark on cards and pins is
-- boost_tier, and the place screen shows the request count. The revoke hid
-- nothing a guest can't see. This is the rollback that migration named.
--
-- Idempotent: granting a privilege already held is a no-op.
--
-- Rollback: revoke select (request_count, boost_tier) on public.places from
--   public, anon, authenticated; (only after every anon read drops them).

grant select (request_count, boost_tier) on public.places to anon, authenticated;
