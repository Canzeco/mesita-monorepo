-- MESITA-8199: two reads of opens and likes that nothing calls go.
--
-- place_activity_feed was Social's read until social_feed_page and
-- social_place_page (MESITA-8173); place_views_log was Business' until
-- place_views_page (MESITA-8185). Read in production on 2026-12-30: no Edge
-- Function on main, SQL body or cron job names either.
--
-- Rollback: a follow-up migration that creates them again, service_role only,
-- from 20270126100600_social_feed_tuple_cursor_blocks_view_limit.sql (the feed)
-- and 20270212003000_owner_private_names.sql (the log). No data is touched.

drop function if exists public.place_activity_feed(integer, timestamptz, uuid, uuid, uuid, text);
drop function if exists public.place_views_log(uuid, timestamptz, integer, text, text, bigint, text[]);
