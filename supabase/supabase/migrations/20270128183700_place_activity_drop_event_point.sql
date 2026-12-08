-- MESITA-6207 (follow-up of MESITA-6190): place_activity forgets where an
-- event happened.
--
-- MESITA-2853 (20261027110000_place_activity_event_point.sql) gave every
-- Social event the member's device point (lat, lng) so the feed could show
-- the distance from where it happened. MESITA-6190 (#6045) stopped every
-- reader and writer: place_activity_feed lost its lat/lng columns
-- (20270126100600_social_feed_tuple_cursor_blocks_view_limit.sql), the feed
-- measures the viewer to the place instead, and consumer-activity-track no
-- longer stores a point. Nothing reads or writes the two columns any more.
--
-- 1. The check place_activity_event_point_check goes.
-- 2. The columns lat and lng go.
--
-- Rollback: re-add both nullable double precision columns and the check from
-- 20261027110000_place_activity_event_point.sql. The points are not kept.

alter table public.place_activity
  drop constraint if exists place_activity_event_point_check;

-- contract-drop-ok: #6045
alter table public.place_activity
  drop column if exists lat,
  drop column if exists lng;
