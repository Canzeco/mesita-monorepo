-- MESITA-6197 — the cron jobs read the project URL from Vault, and the
-- keep-warm ping stops carrying the service-role key.
--
-- 1. Every cron job that calls an Edge Function carried the production
--    project URL in its command text, written into the migration that
--    scheduled it. A staging project, a restored copy or a new project ref
--    would have pinged production. Now the jobs build the URL from the Vault
--    secret project_url, read when the job fires:
--      (select decrypted_secret from vault.decrypted_secrets
--        where name = 'project_url') || '/functions/v1/<function>'
--    project_url is created here once, from the base URL the live jobs already
--    carry (so this migration writes no URL of its own and a fresh project
--    gets none until someone creates the secret). With no secret the URL is
--    null, net.http_post refuses it and cron.job_run_details shows the failed
--    run: a job never calls a project it was not pointed at.
--    A job scheduled by a later migration reads the same secret.
--
-- 2. keep-console-warm (MESITA-5468) pings functions that answer
--    x-mesita-warm before any auth, yet sent the service-role key and
--    X-Internal-Caller on every ping, 20k times a day. It now sends the anon
--    key (Vault secret anon_key, the project's publishable key, which the
--    gateway's JWT check accepts) and no X-Internal-Caller.
--    Until anon_key exists in Vault the job falls back to the scheduler key,
--    so the warm-up never stops: creating anon_key is the one step left
--    (select vault.create_secret('<publishable key>', 'anon_key');).
--
-- Idempotent: a job whose command no longer holds a literal project URL is
-- left alone, and the secret is created only when missing.
-- Rollback: put the literal URL back into each job's command with
-- cron.alter_job; the secrets can stay.

do $cron$
declare
  v_url text;
  j record;
  v_cmd text;
  v_n integer := 0;
begin
  if not exists (select 1 from vault.secrets s where s.name = 'project_url') then
    select (regexp_match(c.command, '(https://[a-z0-9]+\.supabase\.co)/functions/v1/'))[1]
      into v_url
      from cron.job c
     where c.command ~ 'https://[a-z0-9]+\.supabase\.co/functions/v1/'
     order by c.jobid
     limit 1;
    if v_url is not null then
      perform vault.create_secret(v_url, 'project_url', 'MESITA-6197: the project base URL; cron jobs build their Edge Function URLs from it');
    end if;
  end if;

  for j in
    select c.jobid, c.jobname, c.command
      from cron.job c
     where c.command ~ '''https://[a-z0-9]+\.supabase\.co/functions/v1/'
  loop
    v_cmd := regexp_replace(
      j.command,
      '''https://[a-z0-9]+\.supabase\.co/functions/v1/',
      '(select decrypted_secret from vault.decrypted_secrets where name = ''project_url'') || ''/functions/v1/',
      'g');

    if j.jobname = 'keep-console-warm' then
      -- The anon key when Vault holds it, else the scheduler key; no caller header.
      v_cmd := regexp_replace(
        v_cmd,
        'select decrypted_secret from vault\.decrypted_secrets\s+where name = ''scheduler_service_role_key''',
        'select decrypted_secret from vault.decrypted_secrets where name in (''anon_key'', ''scheduler_service_role_key'') order by (name = ''anon_key'') desc limit 1');
      v_cmd := regexp_replace(v_cmd, '''X-Internal-Caller'',\s*''pg_cron'',\s*', '');
    end if;

    if v_cmd <> j.command then
      perform cron.alter_job(job_id := j.jobid, command := v_cmd);
      v_n := v_n + 1;
    end if;
  end loop;

  raise notice 'MESITA-6197: % cron job(s) now read project_url from Vault', v_n;
end
$cron$;
