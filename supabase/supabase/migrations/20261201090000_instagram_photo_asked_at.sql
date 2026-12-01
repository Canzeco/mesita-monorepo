-- MESITA-5342 — "Use my Instagram photo" at most once an hour. Pato,
-- 2026-12-01: "use my instagram photo must have a limit btw, only once every
-- hour or something". consumer-web-update-profile stamps this when it saves a
-- yes and refuses another yes within 60 minutes of it (photo_too_soon).
--
-- Rollback: alter table public.consumers drop column instagram_photo_asked_at;

alter table public.consumers add column if not exists instagram_photo_asked_at timestamptz;

comment on column public.consumers.instagram_photo_asked_at is
  'MESITA-5342: when the guest last tapped Use my Instagram photo. A new yes within 60 minutes is refused (consumer-web-update-profile, photo_too_soon).';
