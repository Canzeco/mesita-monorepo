-- MESITA-6530 — Database hygiene from Doctor 2026-12-09 (MESITA-6525).
--
-- 1. (2.4) The reset keeps platform_stripe_prices. It is configuration (the
--    Stripe Price each platform price charges), so it is a row in
--    admin_reset_preserve. The reset's livemode guard now skips every
--    preserved table: a table the wipe keeps strands nothing in Stripe, and a
--    live Price row would otherwise refuse every reset after pricing go-live.
--    Body: 20270126103500_admin_reset_skips_agreements_and_unpaid.sql as it
--    runs in the cloud (read back 2026-12-09), plus that one condition.
-- 2. (2.2) public.rls_auto_enable() and the event trigger ensure_rls exist in
--    the cloud but no migration made them. Created here exactly as they are
--    live (pg_get_functiondef and pg_event_trigger, read 2026-12-09): every
--    new table in public gets row level security. Idempotent: the function is
--    replaced, the trigger is created only when missing.
-- 3. (3.5) Indexes for three foreign keys the advisor lists as unindexed.
-- 4. (6.4) consumer_code_generate() skips codes already taken. When the
--    sequence has fallen behind the stored codes (a seed or a restore wrote
--    codes without it), it jumps past the highest stored code once and goes
--    on, instead of answering 500 "consumer code collision".
-- 5. (3.4) A cron_http_failed finding names its job and URL. Every cron job
--    that calls net.http_post now calls internal.cron_http_post(job := ...),
--    which posts the same request and records (request id, job, url) in
--    internal.cron_http_requests; cron_http_failures_scan joins it and writes
--    job and url into the finding's detail. A request with no record (a job
--    scheduled later with a bare net.http_post) still lists, unnamed.
--    decision: the self-call timeouts stay as they are. The timeouts seen are
--    DNS stalls at keep-console-warm's 5 s, not slow functions; naming the job
--    lets Money issues tell warm-ping noise from a money cron.
--
-- Safe on live data: one function body change each, one new table, one
-- registry row, three indexes, cron commands rewritten in place (same URL,
-- headers, body and timeout). Idempotent.
--
-- Rollback: re-run admin_reset_database and consumer_code_generate from
-- 20270126103500 and 20261204150000; delete from admin_reset_preserve where
-- table_name = 'platform_stripe_prices'; re-run cron_http_failures_scan from
-- 20270126102500; for each job, cron.alter_job(jobid, command :=
-- replace(command, 'internal.cron_http_post(job := ''<name>'', ', 'net.http_post('));
-- drop table internal.cron_http_requests; drop function internal.cron_http_post;
-- the indexes and the event trigger may stay.

-- ── 1. The reset keeps platform_stripe_prices ──────────────────────────────

insert into public.admin_reset_preserve (table_name, reason) values
  ('platform_stripe_prices', 'MESITA-6530: the Stripe Price each platform price charges is configuration, kept with platform_prices.')
on conflict (table_name) do nothing;

create or replace function public.admin_reset_database()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'auth', 'pg_temp'
as $function$
declare
  keep_tables text[];
  wipe_tables text[];
  deleted_users bigint;
  deleted_flow_states bigint;
  missing_required text[];
  open_money jsonb;
  open_money_count bigint;
  live_rows jsonb;
  live_table text;
  live_sample jsonb;
  stripe_accounts text[];
  stripe_customers text[];
  prior_reset text;
begin
  select coalesce(array_agg(p.table_name order by p.table_name), '{}'::text[])
    into keep_tables
    from public.admin_reset_preserve p;

  if not ('admin_reset_preserve' = any (keep_tables)) then
    keep_tables := keep_tables || array['admin_reset_preserve'];
  end if;

  select array_agg(r order by r) into missing_required
    from unnest(array[
      'app_config',
      'super_admins',
      'place_categories',
      'place_families',
      'place_tags'
    ]) r
   where not (r = any (keep_tables));
  if missing_required is not null then
    raise exception
      'admin_reset_preserve is missing required survivor(s): %. Refusing to wipe.',
      missing_required;
  end if;

  if not exists (select 1 from public.super_admins) then
    raise exception
      'super_admins is empty: the wipe would delete every auth user, including yours, and leave nobody able to re-grant admin. Refusing to wipe.';
  end if;

  -- Guard: open LIVE money. Test mode does not block (MESITA-4995).
  -- Lists at most 50 rows; open_money_count is the total.
  -- wallet_refund_attempts has no livemode of its own; it blocks only
  -- through a live payment or purchase.
  with open_rows as (
    select 'wallet_payments' as tbl, id::text as id, status, created_at
      from public.wallet_payments
     where livemode is true and status in ('opening', 'open', 'needs_review')
    union all
    select 'wallet_purchases', id::text, status, created_at
      from public.wallet_purchases
     where livemode is true and status in ('opening', 'open', 'needs_review')
    union all
    select 'premier_refill_purchases', id::text, status, created_at
      from public.premier_refill_purchases
     where livemode is true and status in ('open', 'paid', 'refund_needed')
    union all
    -- An accepted bill holds the guest's credit until it is paid or ends.
    select 'pay_bills', id::text, status, created_at
      from public.pay_bills
     where livemode is true and status = 'accepted'
    union all
    select 'wallet_refund_attempts', r.id::text, r.status, r.created_at
      from public.wallet_refund_attempts r
     where r.status = 'pending'
       and (
         exists (
           select 1 from public.wallet_purchases pu
            where pu.id = r.purchase_id and pu.livemode is true
         )
         or exists (
           select 1 from public.wallet_payments p
            where p.id = r.payment_id and p.livemode is true
         )
       )
  )
  select count(*),
         coalesce(
           (select jsonb_agg(jsonb_build_object('table', o.tbl, 'id', o.id, 'status', o.status)
                             order by o.created_at desc)
              from (select * from open_rows order by created_at desc limit 50) o),
           '[]'::jsonb)
    into open_money_count, open_money
    from open_rows;

  -- Guard: live Stripe objects, in every public table with a livemode
  -- column. Up to 5 sample ids per table (the Stripe id where the table has
  -- one, else the row id).
  -- MESITA-6250: place_credit_lines is an agreement, not a Stripe object, and
  -- a checkout that never took money and carries no Stripe id strands nothing.
  -- MESITA-6530: a preserved table is not wiped, so it strands nothing either
  -- (platform_stripe_prices holds live Prices after pricing go-live).
  live_rows := '[]'::jsonb;
  for live_table in
    select c.table_name
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name
     where c.table_schema = 'public'
       and c.column_name = 'livemode'
       and t.table_type = 'BASE TABLE'
       and c.table_name <> 'place_credit_lines'
       and c.table_name::text <> all (keep_tables)
     order by c.table_name
  loop
    execute format(
      'select coalesce(jsonb_agg(jsonb_build_object(''table'', %L, ''id'', '
        || 'coalesce(j->>''stripe_account_id'', j->>''stripe_customer'', j->>''id'', ''?''))), ''[]''::jsonb) '
        || 'from (select s.j from (select to_jsonb(x) as j from public.%I x where x.livemode is true) s '
        || 'where not ('
        || 's.j ? ''paid_at'' and s.j ? ''status'' and s.j->>''paid_at'' is null '
        || 'and s.j->>''status'' in (''expired'', ''failed'', ''declined'', ''cancelled'') '
        || 'and not exists (select 1 from jsonb_each_text(s.j) e '
        || 'where e.key ~ ''^stripe_(.+_id|customer)$'' and e.value is not null)'
        || ') limit 5) l',
      live_table, live_table)
      into live_sample;
    live_rows := live_rows || live_sample;
  end loop;

  if open_money_count > 0 or jsonb_array_length(live_rows) > 0 then
    return jsonb_build_object(
      'ok', false,
      'refused', to_jsonb(array_remove(array[
        case when open_money_count > 0 then 'open_money' end,
        case when jsonb_array_length(live_rows) > 0 then 'livemode' end
      ], null)),
      'open_money', open_money,
      'open_money_count', open_money_count,
      'livemode_rows', live_rows
    );
  end if;

  -- What the wipe strands in Stripe (test mode, by the guard above).
  select coalesce(array_agg(distinct a.stripe_account_id order by a.stripe_account_id), '{}'::text[])
    into stripe_accounts
    from public.place_payment_accounts a
   where a.stripe_account_id is not null;

  select coalesce(array_agg(distinct s.customer_id order by s.customer_id), '{}'::text[])
    into stripe_customers
    from (
      select sc.stripe_customer as customer_id from public.consumer_stripe_customers sc
    ) s
   where s.customer_id is not null;

  select coalesce(array_agg(format('public.%I', c.relname) order by c.relname), '{}'::text[])
    into wipe_tables
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relkind in ('r', 'p')
     and not c.relispartition
     and c.relname <> all (keep_tables)
     and not exists (
       select 1 from pg_depend d
        where d.objid = c.oid
          and d.classid = 'pg_class'::regclass
          and d.deptype = 'e'
     );

  if coalesce(array_length(wipe_tables, 1), 0) > 0 then
    -- MESITA-5964: the ledger guard lets this truncate through, and only
    -- this one. The flag goes back to what it was right after; an error
    -- rolls it back with the (sub)transaction.
    prior_reset := pg_catalog.current_setting('mesita.reset', true);
    perform pg_catalog.set_config('mesita.reset', 'on', true);
    execute format(
      'truncate table %s restart identity cascade',
      array_to_string(wipe_tables, ', ')
    );
    perform pg_catalog.set_config('mesita.reset', coalesce(prior_reset, ''), true);
  end if;

  -- Guest codes start again at 0000-0000.
  perform setval('public.consumer_code_seq', 0, false);

  perform public.seed_place_families();
  perform public.seed_place_categories();
  perform public.seed_place_tags();

  delete from auth.users u
  where not exists (
    select 1
    from public.super_admins sa
    where (u.email is not null and lower(u.email) = lower(sa.email))
       or (sa.user_id is not null and sa.user_id = u.id)
  );
  get diagnostics deleted_users = row_count;

  delete from auth.flow_state f
   where f.user_id is null
      or not exists (select 1 from auth.users u where u.id = f.user_id);
  get diagnostics deleted_flow_states = row_count;

  return jsonb_build_object(
    'ok', true,
    'truncated_tables', coalesce(array_length(wipe_tables, 1), 0),
    'preserved_tables', coalesce(array_length(keep_tables, 1), 0),
    'deleted_auth_users', deleted_users,
    'deleted_flow_states', deleted_flow_states,
    'stripe_left_behind', jsonb_build_object(
      'connected_accounts', to_jsonb(stripe_accounts),
      'customers', to_jsonb(stripe_customers)
    ),
    'reset_at', now()
  );
end;
$function$;

-- ── 2. rls_auto_enable and ensure_rls, as they are live ────────────────────

create or replace function public.rls_auto_enable()
 returns event_trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'pg_temp'
as $function$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;

revoke all on function public.rls_auto_enable() from public, anon, authenticated;
grant execute on function public.rls_auto_enable() to service_role;

comment on function public.rls_auto_enable() is
  'MESITA-6530: the event trigger ensure_rls runs this after CREATE TABLE, CREATE TABLE AS and SELECT INTO: every new table in public gets row level security. Made in the cloud before any migration did; this migration states it as it runs live.';

do $do$
begin
  if not exists (select 1 from pg_event_trigger where evtname = 'ensure_rls') then
    create event trigger ensure_rls
      on ddl_command_end
      when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      execute function public.rls_auto_enable();
  end if;
end
$do$;

-- ── 3. Indexes for three foreign keys ──────────────────────────────────────

create index if not exists partner_commissions_partner_code_idx
  on public.partner_commissions (partner_id, code);
create index if not exists premier_renewal_reminders_notification_idx
  on public.premier_renewal_reminders (notification_id);
create index if not exists wallet_dispute_holds_place_idx
  on public.wallet_dispute_holds (place_id);

-- ── 4. Guest codes skip codes already taken ────────────────────────────────

create or replace function public.consumer_code_generate()
 returns text
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_seq bigint;
  v_code text;
  v_max bigint;
  v_jumped boolean := false;
begin
  loop
    -- nextval raises past 99999999 (no cycle): the code space is exhausted.
    v_seq := nextval('public.consumer_code_seq');
    v_code := lpad((v_seq / 10000)::text, 4, '0') || '-' || lpad((mod(v_seq, 10000))::text, 4, '0');
    if not exists (select 1 from public.consumers where code = v_code) then
      return v_code;
    end if;
    -- MESITA-6530: the sequence fell behind the stored codes. Jump past the
    -- highest one once, then step over any still taken.
    if not v_jumped then
      v_jumped := true;
      select max(replace(c.code, '-', '')::bigint) into v_max
        from public.consumers c
       where c.code is not null;
      if v_max is not null and v_max >= v_seq then
        perform setval('public.consumer_code_seq', v_max, true);
      end if;
    end if;
  end loop;
end;
$function$;

comment on function public.consumer_code_generate() is
  'MESITA-5453: the next free guest code, 0000-0000 onward, from consumer_code_seq. MESITA-6530: a code already taken is skipped (the sequence jumps past the highest stored code once), never a 500.';

-- ── 5. cron_http_failed names its job and URL ──────────────────────────────

create table if not exists internal.cron_http_requests (
  request_id bigint primary key,
  jobname    text not null,
  url        text not null,
  created_at timestamptz not null default now()
);

revoke all on table internal.cron_http_requests from public, anon, authenticated;

comment on table internal.cron_http_requests is
  'MESITA-6530: which cron job made each pg_net request (net._http_response keeps no URL). Written by internal.cron_http_post, read and pruned (older than 1 day) by internal.cron_http_failures_scan.';

create or replace function internal.cron_http_post(
  job text,
  url text,
  headers jsonb default '{"Content-Type": "application/json"}'::jsonb,
  body jsonb default '{}'::jsonb,
  timeout_milliseconds integer default 5000
)
returns bigint
language plpgsql
set search_path to pg_catalog, pg_temp
as $function$
declare
  v_id bigint;
begin
  v_id := net.http_post(
    url := cron_http_post.url,
    body := cron_http_post.body,
    headers := cron_http_post.headers,
    timeout_milliseconds := cron_http_post.timeout_milliseconds
  );
  insert into internal.cron_http_requests (request_id, jobname, url)
    values (v_id, cron_http_post.job, cron_http_post.url);
  return v_id;
end;
$function$;

revoke all on function internal.cron_http_post(text, text, jsonb, jsonb, integer) from public, anon, authenticated;

comment on function internal.cron_http_post(text, text, jsonb, jsonb, integer) is
  'MESITA-6530: net.http_post for a cron job that names itself, so a failed call lists on Money issues with its job and URL. A cron job calls this, never net.http_post.';

-- Rewrite every cron job that calls net.http_post to name itself.
do $do$
declare
  j record;
begin
  for j in
    select jobid, jobname, command from cron.job
     where command like '%net.http_post(%' and jobname is not null
  loop
    perform cron.alter_job(
      j.jobid,
      command := replace(j.command, 'net.http_post(', format('internal.cron_http_post(job := %L, ', j.jobname))
    );
  end loop;
end
$do$;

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
  'MESITA-6205: lists a cron job''s failed HTTP call (non-2xx, timeout, transport error; read from net._http_response, about 6 hours kept) as a wallet_reconcile_findings row, check cron_http_failed. Run by job scan-cron-http-failures every 5 minutes. MESITA-6530: the detail names the job and URL (internal.cron_http_requests, written by internal.cron_http_post).';
