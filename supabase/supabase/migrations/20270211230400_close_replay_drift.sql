-- MESITA-7802: a database built from the migrations ends where the cloud is.
--
-- The schema fingerprint (MESITA-7800) found three things a replay builds and
-- the cloud does not have. The cloud is the truth for all three: nothing reads
-- them. On the cloud every statement below finds nothing to do.
--
-- Rollback: nothing changes on the cloud. A replay gets them back with a
-- migration that re-adds the column, its check and its index, re-inserts the
-- bucket rows and runs `create extension pg_graphql`.

-- 1. place_media_assets.image_id (20260601043000): dropped from the cloud by
--    hand before the venue -> place rename, with its check and its index.
drop index if exists public.venue_media_assets_image_id_uq;
alter table public.place_media_assets
  drop constraint if exists venue_media_assets_image_id_sha256_chk,
  drop column if exists image_id;

-- 2. Five buckets the cloud lost through the Storage API: atlas and
--    atlas-snapshots (0062), venue-images (20260711182500), story-emulator and
--    story-media (the Story feature's, gone with it). Storage refuses a DELETE
--    on its tables unless storage.allow_delete_query is 'true' for the
--    transaction (the pattern of 20261011015923). A bucket that still holds an
--    object is left alone and stops the migration: its files would be orphaned.
do $buckets$
declare
  doomed text[] := array['atlas', 'atlas-snapshots', 'venue-images', 'story-emulator', 'story-media'];
  held text;
begin
  if to_regclass('storage.buckets') is null then
    return;
  end if;
  select string_agg(distinct o.bucket_id, ', ') into held
    from storage.objects o where o.bucket_id = any (doomed);
  if held is not null then
    raise exception 'MESITA-7802: bucket(s) % still hold objects; empty them through the Storage API first', held;
  end if;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.buckets where id = any (doomed);
end
$buckets$;

-- 3. pg_graphql ships enabled in the image; the cloud has it off and nothing
--    calls GraphQL (clients call Edge Functions).
drop extension if exists pg_graphql;
