-- MESITA-5524 — a signed-out view carries the visitor's session id.
--
-- Pato, 2026-12-04: "in views in the business console … you just say anonymous
-- user and a random id or whatever makes sense". A signed-out open is still a
-- place_events row with no consumer (MESITA-4326: no auth user, no consumers
-- row). The guest app now makes a random id per session and sends it with the
-- view; the row keeps it, so Business Views' log can tell one visitor from
-- another ("Anonymous user · 4F2A91"). It names nobody and joins nothing.
--
-- Additive only: place_views_events and place_views_log keep their shape, so
-- the functions deployed before this run unchanged. The log's Edge Function
-- reads the id from the table for the signed-out rows of its page.
--
-- Rollback: drop the index, the constraint and the column.

alter table public.place_events add column anonymous_id uuid;

alter table public.place_events
  add constraint place_events_anonymous_id_no_consumer
  check (anonymous_id is null or consumer_id is null);

comment on column public.place_events.anonymous_id is
  'MESITA-5524: the signed-out visitor''s session id, made on their device. Only on a row with no consumer; null on views from before it.';

-- The 30-minute rule's lookup for a signed-out view (consumer-activity-track).
create index place_events_anonymous_idx
  on public.place_events (anonymous_id, place_id, created_at desc)
  where anonymous_id is not null;
