-- MESITA-6825 — a keep-console-warm ping that fails is not a money issue.
--
-- Doctor 2026-12-13 (MESITA-6822): wallet_reconcile_findings held 210 rows,
-- all check cron_http_failed, and 209 of them were 5-second DNS timeouts of
-- keep-console-warm (112 named, 97 from before MESITA-6530 named the job). They
-- buried the money findings on Admin › Money issues.
--
-- decision: internal.cron_http_failures_scan skips keep-console-warm's calls.
-- That job only pings Edge Functions every 30 seconds to keep them warm; a
-- missed ping costs one cold start and moves no money, and the next ping comes
-- 30 seconds later. Every other job's failed call (settle-wallet, sweep-bills,
-- sync-*, reconcile-wallet, …) still lists, named, as before. The ping's 5 s
-- timeout stays: it is the only job with that timeout, which is what makes the
-- old unnamed rows attributable.
--
-- decision: the existing noise is resolved, not deleted, the same way Mark
-- resolved does it (a wallet_money_issue_resolutions row with a note,
-- resolved_by null = the system), so the history stays readable. Resolved: every
-- cron_http_failed finding whose job is keep-console-warm, and every unnamed one
-- whose error is "Timeout of 5000 ms reached" (only keep-console-warm posts
-- with a 5000 ms timeout; read from cron.job 2026-12-13). The unnamed 409 stays
-- open: it is a real answer from a function. No money table is touched.
--
-- Body: 20270129113100_db_hygiene.sql as it runs in the cloud, plus the one
-- condition `q.jobname is distinct from 'keep-console-warm'`.
--
-- Rollback: re-run cron_http_failures_scan from 20270129113100; delete from
-- wallet_money_issue_resolutions where subject_kind = 'finding' and note like
-- 'MESITA-6825:%'.

create or replace function internal.cron_http_failures_scan()
returns integer
language plpgsql
security definer
set search_path to pg_catalog, pg_temp
as $function$
declare
  v_now timestamptz := now();
  v_found integer;
begin
  begin
    with hits as (
      select r.id, r.status_code, r.timed_out, r.error_msg, r.created, q.jobname, q.url
        from net._http_response r
        left join internal.cron_http_requests q on q.request_id = r.id
       where r.created > v_now - interval '6 hours'
         and (r.timed_out is true or r.error_msg is not null
              or r.status_code is null or r.status_code not between 200 and 299)
         and q.jobname is distinct from 'keep-console-warm'
    ), up as (
      insert into public.wallet_reconcile_findings (check_key, subject_kind, subject_id, detail, first_seen_at, last_seen_at)
      select 'cron_http_failed', 'cron_call', md5('net._http_response:' || h.id)::uuid,
             jsonb_build_object('request_id', h.id, 'job', h.jobname, 'url', h.url,
                                'status_code', h.status_code, 'timed_out', h.timed_out,
                                'error', h.error_msg, 'called_at', h.created),
             v_now, v_now
        from hits h
      on conflict (check_key, subject_kind, subject_id)
        do update set last_seen_at = excluded.last_seen_at
      returning 1
    )
    select count(*) into v_found from up;
    delete from internal.cron_http_requests where created_at < v_now - interval '1 day';
    insert into public.wallet_reconcile_runs (check_key, ran_at, ok, found) values ('cron_http_failed', v_now, true, v_found);
  exception when others then
    insert into public.wallet_reconcile_runs (check_key, ran_at, ok, found, error) values ('cron_http_failed', v_now, false, 0, sqlerrm);
    v_found := 0;
  end;
  return v_found;
end;
$function$;
revoke all on function internal.cron_http_failures_scan() from public, anon, authenticated;

comment on function internal.cron_http_failures_scan() is
  'MESITA-6205: lists a cron job''s failed HTTP call (non-2xx, timeout, transport error; read from net._http_response, about 6 hours kept) as a wallet_reconcile_findings row, check cron_http_failed. Run by job scan-cron-http-failures every 5 minutes. MESITA-6530: the detail names the job and URL (internal.cron_http_requests, written by internal.cron_http_post). MESITA-6825: keep-console-warm''s pings are skipped, they move no money.';

-- The noise already listed: resolved with a note, never deleted.
insert into public.wallet_money_issue_resolutions (subject_kind, subject_id, note, resolved_by)
select 'finding', f.id,
       'MESITA-6825: a keep-console-warm warm-up ping timed out (DNS); no money moved and the scan no longer lists these.',
       null
  from public.wallet_reconcile_findings f
 where f.check_key = 'cron_http_failed'
   and (f.detail->>'job' = 'keep-console-warm'
        or (f.detail->>'job' is null and f.detail->>'error' like 'Timeout of 5000 ms reached.%'))
on conflict (subject_kind, subject_id) do nothing;
