-- MESITA-8244 (Pato, 2027-01-02, on MESITA-8239, the stored Social data:
-- "REMOVE IT"): step one of two. Social left Mesita in MESITA-8234; this drops
-- what only Social read.
--
-- - place_like_preview, each place's three newest likers: copies of rows that
--   stay in place_activity, kept by a trigger. It held 3 rows.
-- - The readers of the feed, the place's tab, the person page and the cards'
--   faces, the sender for feed:all, and the day private likes began to show.
--
-- Kept, because live features read them: place_activity, place_events,
-- place_like_counts and their triggers (the heart, Liked, both totals, Mesita
-- Business), consumers.social_private, consumer_social_level and
-- place_like_shown. The read policy of feed:all stays for installed phones.
-- social_blocks goes in step two (MESITA-8245), once closing an account no
-- longer clears it.
--
-- Rollback: the shapes are in git (docs/future/social.md names them), and the
-- newest likers can be computed again from place_activity.

begin;

set local lock_timeout = '5s';

drop trigger place_activity_to_like_preview on public.place_activity;

drop function public.place_recent_likers(uuid[], integer, uuid);
drop function internal.place_activity_to_like_preview();
drop function internal.place_like_preview_refresh(uuid, boolean);
drop function internal.place_like_preview_refresh_stale(uuid[]);
drop function internal.place_like_preview_compute(uuid[], timestamptz);
drop table public.place_like_preview;

drop function public.social_feed_page(integer, timestamptz, uuid, uuid, text, boolean);
drop function public.social_place_page(uuid, integer, timestamptz, uuid, text, boolean);
drop function public.place_activity_history_by(uuid, text, timestamptz, integer);
drop function internal.place_activity_announce_feed();
drop function internal.realtime_feed_send(uuid);

alter table public.app_config drop column social_private_likes_since;

commit;
