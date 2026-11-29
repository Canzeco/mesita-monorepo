-- MESITA-5218 — many waiter codes per place, each with one waiter's name (Pato,
-- 2026-11-29: "better in the business console enable to create multiple codes,
-- each with one associated waiter name"; "don't ask for waiter name"). Reverses
-- MESITA-4904's one code per place. Mesita still makes every code at random.
--
-- place_waiters already holds a name per row (MESITA-4871), unique per place
-- among live rows (place_waiters_name); a bill keeps the code's waiter and the
-- EF writes that waiter's name on it. A code is unique in its place, since the
-- code alone picks the waiter there (waiter_code_try).
--
-- name_required and waiter_name_required stay one deploy: the sign-in EF live
-- until this PR's redeploy still calls them. Nothing new reads them.
-- Rollback: drop place_waiters_code and recreate place_waiters_one_code after
-- removing all but one live row per place.
drop index if exists public.place_waiters_one_code;
create unique index if not exists place_waiters_code
  on public.place_waiters (place_id, code) where removed_at is null and code is not null;
comment on table public.place_waiters is
  'MESITA-5218: a place''s waiter codes, each a waiter''s name and a 6-digit code Mesita makes. lookup_hash keys the waiter''s tokens; null once removed. EF-only.';
comment on column public.place_waiters.name_required is 'MESITA-5218: read by nothing; dropped with waiter_name_required in a later migration.';
