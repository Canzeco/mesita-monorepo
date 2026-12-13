-- MESITA-6530 — a new public table gets row level security by itself
-- (ensure_rls, as it runs in the cloud), and a failed cron call on Money
-- issues names the job that made it. MESITA-6825: a keep-console-warm ping
-- that fails lists nothing, it moves no money.

begin;

create extension if not exists pgtap with schema public;

select plan(7);

-- ━━━ ensure_rls ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  exists (select 1 from pg_event_trigger
           where evtname = 'ensure_rls' and evtenabled = 'O'
             and evtfoid = 'public.rls_auto_enable()'::regprocedure),
  'the event trigger ensure_rls runs public.rls_auto_enable()'
);

create table public.mesita_6530_rls_probe (id int);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.mesita_6530_rls_probe'::regclass),
  'a table created in public has row level security on at once'
);

-- ━━━ cron calls name their job ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is_empty(
  $$select jobname from cron.job where command like '%net.http_post(%'$$,
  'no cron job calls net.http_post directly: each goes through internal.cron_http_post'
);

create temp table probe_req as
  select internal.cron_http_post(job := 'mesita-6530-probe', url := 'http://127.0.0.1:9/functions/v1/probe') as id;
select is(
  (select jobname || ' ' || url from internal.cron_http_requests where request_id = (select id from probe_req)),
  'mesita-6530-probe http://127.0.0.1:9/functions/v1/probe',
  'internal.cron_http_post records the job and URL of its request'
);

insert into net._http_response (id, status_code, timed_out, error_msg, created)
  values ((select id from probe_req), 503, false, null, now());
create temp table scan_out as select internal.cron_http_failures_scan() as found;

select is(
  (select detail->>'job' from public.wallet_reconcile_findings
    where check_key = 'cron_http_failed'
      and subject_id = md5('net._http_response:' || (select id from probe_req))::uuid),
  'mesita-6530-probe',
  'a failed cron call''s finding names its job'
);
select is(
  (select detail->>'url' from public.wallet_reconcile_findings
    where check_key = 'cron_http_failed'
      and subject_id = md5('net._http_response:' || (select id from probe_req))::uuid),
  'http://127.0.0.1:9/functions/v1/probe',
  'and its URL'
);

-- MESITA-6825: a warm-up ping's failure is not a money finding.
create temp table warm_req as
  select internal.cron_http_post(job := 'keep-console-warm', url := 'http://127.0.0.1:9/functions/v1/warm') as id;
insert into net._http_response (id, status_code, timed_out, error_msg, created)
  values ((select id from warm_req), null, true, 'Timeout of 5000 ms reached.', now());
create temp table warm_scan as select internal.cron_http_failures_scan() as found;
select is_empty(
  format($$select 1 from public.wallet_reconcile_findings where check_key = 'cron_http_failed' and subject_id = %L::uuid$$,
         md5('net._http_response:' || (select id from warm_req))),
  'a failed keep-console-warm ping writes no Money issues finding'
);

select * from finish();

rollback;
