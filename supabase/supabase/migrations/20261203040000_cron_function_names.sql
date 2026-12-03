-- MESITA-5485 (backend refactor 3a): the cron Edge Functions are named by
-- caller, cron-<thing>-<verb>. Same jobs, same schedules, same auth; only the
-- function in each job's URL changes. The migration lands a few minutes before
-- the renamed functions deploy, so a few ticks may 404 (as in
-- 20261029080000); the next tick picks up the work. The old cloud copies stay
-- until scripts/cleanup-retired-efs.sh deletes them three days later.
do $$
declare
  j record;
  renamed text;
begin
  for j in select jobid, command from cron.job where command like '%/functions/v1/supabase-cron-%' loop
    renamed := j.command;
    renamed := replace(renamed, '/functions/v1/supabase-cron-refresh-instagram-token''', '/functions/v1/cron-instagram-token-refresh''');
    renamed := replace(renamed, '/functions/v1/supabase-cron-sync-place-creates''', '/functions/v1/cron-place-creates-sync''');
    renamed := replace(renamed, '/functions/v1/supabase-cron-sync-premier''', '/functions/v1/cron-premier-sync''');
    renamed := replace(renamed, '/functions/v1/supabase-cron-retry-reservations''', '/functions/v1/cron-reservations-retry''');
    renamed := replace(renamed, '/functions/v1/supabase-cron-reconcile-wallet''', '/functions/v1/cron-wallet-reconcile''');
    renamed := replace(renamed, '/functions/v1/supabase-cron-settle-wallet''', '/functions/v1/cron-wallet-settle''');
    if renamed <> j.command then
      perform cron.alter_job(job_id := j.jobid, command := renamed);
    end if;
  end loop;
end $$;
