-- MESITA-8217: the storage bucket `reward-cards` goes, the last of Rewards.
--
-- Production, 2026-12-30: 0 files and no upload under way. No code names it
-- since MESITA-8215. A bucket that holds a file stops this migration whole: its
-- files must leave through the Storage API first, or their bytes stay behind.
--
-- Supabase guards deletes on its storage tables; the setting below lets this one
-- transaction through, as 20270211230400_close_replay_drift.sql did.
--
-- Rollback: a follow-up migration that creates the bucket again, empty.

do $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'reward-cards') then
    raise exception 'reward-cards holds files: empty it through the Storage API first';
  end if;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.buckets where id = 'reward-cards';
  perform set_config('storage.allow_delete_query', 'false', true);
end $$;
