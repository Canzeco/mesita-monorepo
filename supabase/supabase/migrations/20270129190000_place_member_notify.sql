-- MESITA-6552 — the phone notifications a member of a place's team wants.
--
-- Pato, 2026-12-09: "in settings also enable notifications". Business ›
-- General gets a Notifications card: one switch per event the place's team
-- hears about on the phone (New bid · Voucher sold · Table request · Payout
-- sent or failed). The switches are each member's own, so they live on the
-- member's seat:
--
--   place_members.notify   { "<event>": true | false }. A key it does not
--                          hold reads its default (on); the events and
--                          their defaults are _shared/business/team-push.ts,
--                          the one reader. Written only by
--                          _shared/business/place-managers.ts
--                          (business-notifications-set).
--
-- Additive: one column with a default, no data changes. EF-only, as the
-- table is (RLS on, no policies).

alter table public.place_members
  add column if not exists notify jsonb not null default '{}'::jsonb;

alter table public.place_members
  drop constraint if exists place_members_notify_object;
alter table public.place_members
  add constraint place_members_notify_object check (jsonb_typeof(notify) = 'object');

comment on column public.place_members.notify is
  'MESITA-6552 This member''s phone notification switches for this place: {"<event>": boolean}. A missing key reads its default (_shared/business/team-push.ts). Written by business-notifications-set only.';
