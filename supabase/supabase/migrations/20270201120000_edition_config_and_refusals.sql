-- MESITA-6908 — Admin › Configurations › Edition: the rules for what a person
-- changes by hand.
--
-- 1. app_config.edition_config holds the Edition page's settings:
--    { check_photos, check_text, refused_categories, max_photo_mb,
--      max_gallery_photos }. The keys, their defaults and their ranges are code
--    (_shared/edition/edition-config.ts, the one reader); a missing key reads
--    its default, so the empty blob this column lands with means both checks
--    on. Written by the admin console through the `edition` section of
--    admin-config-update.
--
-- 2. edition_refusals is the trail: one row each time a hand edit is refused
--    by a check (or the check could not run). Who, which place, which door,
--    which check, the categories, when. Never the photo, never the text.
--    EF-only: RLS on, no policy, no client grant. place_id and user_id carry
--    no foreign key, so the trail outlives the place and the account.
--
-- Additive and idempotent: one new column with a default and one new table.
-- No function that runs today reads either. Rollback: drop both.

alter table public.app_config
  add column if not exists edition_config jsonb not null default '{}'::jsonb;

comment on column public.app_config.edition_config is
  'MESITA-6908: the Edition page''s settings (the safety checks on hand edits and the photo limits). A missing key reads the default in _shared/edition/edition-config.ts, the one reader. Written by the admin console (the edition section).';

create table if not exists public.edition_refusals (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid,
  place_id uuid,
  door text not null check (char_length(door) between 1 and 60),
  check_kind text not null check (check_kind in ('photo', 'text')),
  outcome text not null check (outcome in ('refused', 'unavailable')),
  categories text[] not null default '{}'
);

create index if not exists edition_refusals_created_idx
  on public.edition_refusals (created_at desc);

comment on table public.edition_refusals is
  'MESITA-6908: each hand edit a safety check refused, or could not check. Never the photo or the text. Read by Admin › Configurations › Edition. EF-only.';
comment on column public.edition_refusals.door is
  'MESITA-6908: the upload or save the edit came through (place-photo, place-text, guest-photo, guest-text, guest-instagram-photo).';
comment on column public.edition_refusals.outcome is
  'MESITA-6908: refused = the check flagged it; unavailable = the check could not run, so the edit was refused with "Try again".';

alter table public.edition_refusals enable row level security;
revoke all on table public.edition_refusals from public, anon, authenticated;
grant all on table public.edition_refusals to service_role;
