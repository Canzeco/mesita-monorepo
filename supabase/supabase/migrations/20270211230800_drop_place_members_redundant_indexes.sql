-- MESITA-7830: two redundant partial indexes on public.place_members go.
--
-- place_members_place_idx (place_id) where revoked_at is null: a prefix,
-- with the same predicate, of the unique place_members_one_per_guest
-- (place_id, consumer_id) where revoked_at is null; the full
-- place_members_place_id_idx (place_id) covers it too.
-- place_members_consumer_idx (consumer_id) where revoked_at is null: the
-- same key as the full place_members_consumer_id_idx (consumer_id).
-- The full pair arrived for foreign-key coverage (20270126102300) and the
-- partial pair was never removed.
--
-- Production catalog, 2026-12-25: neither index is unique, neither backs a
-- constraint, nothing in pg_depend depends on them, and no function body,
-- view, policy or cron job names them. Uniqueness (place_members_one_owner,
-- place_members_one_per_guest) and foreign-key coverage are untouched. The
-- lookups the planner sends to these two move to the unique or full index.
--
-- An index holds no data. The table is tiny, so the brief ACCESS EXCLUSIVE
-- lock of drop index is instant.
--
-- Rollback: a follow-up migration runs
--   create index if not exists place_members_place_idx
--     on public.place_members (place_id) where revoked_at is null;
--   create index if not exists place_members_consumer_idx
--     on public.place_members (consumer_id) where revoked_at is null;

drop index if exists public.place_members_place_idx;
drop index if exists public.place_members_consumer_idx;
