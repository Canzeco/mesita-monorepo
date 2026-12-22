-- MESITA-7684 — a view says where it came from, when Mesita knows.
--
-- Commerce › Google gives the place a link to its Mesita page tagged
-- utm_source=google, for the Offer it posts on its Google Business Profile.
-- The guest web sends that tag with the view and the row keeps it, so the
-- page can say "Opens from Google, last 30 days". Only a signed-out view
-- carries one (the guest web signs nobody in), written on insert alone.
--
-- A closed list: null or 'google'. A new source is a new migration.
-- Additive only: place_views_events and place_views_log keep their shape.
--
-- Rollback: drop the index, the constraint and the column.

alter table public.place_events add column source text;

alter table public.place_events
  add constraint place_events_source_known
  check (source is null or source = 'google');

comment on column public.place_events.source is
  'MESITA-7684: where a signed-out view came from, as the link''s utm_source said: google or null. Unverified: the address is public.';

-- The opens count of one place (business-payments-get).
create index place_events_source_idx
  on public.place_events (place_id, created_at desc)
  where source is not null;
