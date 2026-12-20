-- MESITA-7537 — an organization can have a logo (Pato, 2026-12-20). Reverses
-- MESITA-7453's "never a logo": with none, its initials are drawn, as before.
--
-- Rollback: alter table public.organizations drop column logo; re-create place_member_leave
--           (20270126095200, with the patch in 20270206190000).

alter table public.organizations
  add column logo text check (logo is null or (logo like 'https://%' and char_length(logo) <= 500));
comment on column public.organizations.logo is
  'MESITA-7537: the logo''s public address in place-images (organizations/<id>/); null draws the initials. Written by business-organization-logo-upload, cleared by business-organization-set.';

comment on column public.edition_refusals.door is
  'MESITA-6908: the upload or save the edit came through (place-photo, place-text, guest-photo, guest-text, guest-instagram-photo, organization-logo).';

-- Nothing calls it since MESITA-7536: a person leaves the organization, never one place.
drop function if exists public.place_member_leave(uuid, uuid);
