-- MESITA-7576 (Pato, 2026-12-20: "the only thing shared must be the auth
-- token and nothing else"). Mesita Business keeps its own face: the name and
-- photo a person shows in Business (Account, the menu, Team), apart from the
-- guest profile in `consumers`. One row a signed-in person, keyed by the auth
-- user; absent until they set one, and Business then shows Google's name and
-- picture from the sign-in. Written only by business-me-update (service role):
-- RLS on, no policy, client roles hold nothing (EF-only).

create table if not exists public.business_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  first_name text check (first_name is null or char_length(first_name) between 1 and 60),
  last_name text check (last_name is null or char_length(last_name) between 1 and 60),
  avatar_url text check (avatar_url is null or char_length(avatar_url) <= 2048),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.business_profiles is
  'Mesita Business''s own name and photo for a person (MESITA-7576); never the guest profile. EF-only.';

alter table public.business_profiles enable row level security;
revoke all on public.business_profiles from anon, authenticated;

-- The photos: business-avatars, uploaded by the signed-in person under their
-- own folder with the name the console writes, <uid>/<epoch ms>-<uuid>.<ext>,
-- as consumer-avatars (20270126102000). Public objects, no listing.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('business-avatars', 'business-avatars', true, 4194304, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "business_avatars_owner_insert" on storage.objects;
create policy "business_avatars_owner_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'business-avatars'
    and name ~ ('^' || (select auth.uid())::text || '/[0-9]+-[0-9a-f-]{36}\.(jpg|png|webp)$')
  );
