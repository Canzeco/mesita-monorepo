-- MESITA-5453 7b (MESITA-5512): contract of MESITA-5507 (#5420, live).
--
-- Every reader and writer uses consumer_instagram. The nine copies on
-- consumers, kept only for the deploy window, go with the window triggers
-- that mirrored old writes. Their checks and consumers_instagram_handle_idx
-- go with the columns.

do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
  lock table public.consumers in access exclusive mode;
end $lock$;

-- Anything an old copy of the code wrote since the backfill is already in
-- consumer_instagram (the window triggers copied it).
drop trigger consumers_instagram_window on public.consumers;
drop trigger consumers_instagram_window_insert on public.consumers;
drop function public.consumers_instagram_window();

-- The base code names these columns only on consumer_instagram (consumerSelect embeds them).
-- contract-drop-ok: #5420
alter table public.consumers
  drop column instagram_handle,
  drop column instagram_handle_shown,
  drop column instagram_followers_count,
  drop column instagram_followers_emulated,
  drop column instagram_verified_at,
  drop column instagram_proved_at,
  drop column instagram_synced_at,
  drop column use_instagram_photo,
  drop column instagram_photo_asked_at;
