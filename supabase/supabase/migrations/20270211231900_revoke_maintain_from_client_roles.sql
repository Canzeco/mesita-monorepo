-- MESITA-7891: anon and authenticated lose MAINTAIN on public.consumers,
-- public.places, public.place_categories and public.place_tags.
--
-- MAINTAIN (PostgreSQL 17: VACUUM, ANALYZE, REINDEX, CLUSTER, REFRESH
-- MATERIALIZED VIEW, LOCK TABLE) reached the two client roles through the
-- platform's default privileges and outlived the revokes that named the older
-- privileges one by one. No client path uses it: clients read the browse tables
-- through PostgREST SELECT only, and consumers has no client grant besides this.
--
-- Production, read-only, 2026-12-25 (PostgreSQL 17.6), relacl before:
--   consumers        {postgres=arwdDxtm/postgres,anon=m/postgres,authenticated=m/postgres,service_role=arwdDxtm/postgres}
--   places           {postgres=arwdDxtm/postgres,anon=m/postgres,authenticated=m/postgres,service_role=arwdDxtm/postgres}
--   place_categories {postgres=arwdDxtm/postgres,anon=rm/postgres,authenticated=rm/postgres,service_role=arwdDxtm/postgres}
--   place_tags       {postgres=arwdDxtm/postgres,anon=rm/postgres,authenticated=rm/postgres,service_role=arwdDxtm/postgres}
-- aclexplode(relacl) over every relation of every schema: these four are the
-- only ones where anon or authenticated hold MAINTAIN, so nothing else joins.
--
-- Only MAINTAIN goes: the table SELECT on place_categories and place_tags, the
-- column grants on places, and postgres and service_role stay as they are.
-- Revoking a privilege a role does not hold is a no-op, so a re-run is safe;
-- REVOKE takes no table lock.
--
-- Rollback: a follow-up migration runs
--   grant maintain on table public.consumers, public.places,
--     public.place_categories, public.place_tags to anon, authenticated;
-- which restores the relacl listed above.

revoke maintain on table
  public.consumers,
  public.places,
  public.place_categories,
  public.place_tags
from anon, authenticated;
