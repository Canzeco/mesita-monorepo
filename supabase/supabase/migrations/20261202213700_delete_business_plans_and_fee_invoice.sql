-- MESITA-5423: delete the outdated products. Pato, 2026-12-02: a place is
-- NEVER billed by Mesita (no plan, subscription or invoice); Mesita is a
-- Stripe Connect platform whose only money from a place will be a fee on each
-- Connect payment (its own issue). Two products leave whole:
--
--   A. the business's own Premier purchase: pledges (place_backings), paid
--      periods (place_premier_periods) and their premier_* RPCs. A place's
--      level (places.boost_tier) now comes only from Upgrade days in
--      place_manual_premier (bought by a guest, or given by Mesita).
--   B. Mesita's fee invoice (place_fee_invoices, place_fee_lines, fee_hold,
--      the fee customer, fee_billed_cents), dormant since MESITA-5418.
--
-- Live data at the time was test only: 1 pledge, 0 periods, 1 invoice and 12
-- fee lines, none livemode.
--
-- 1. The functions that stay stop reading the dropped tables: premier_add_days,
--    premier_refill_check, recompute_place_boost, recompute_due_place_boosts,
--    the place_manual_premier trigger (it no longer pauses a paid period), and
--    admin_reset_database (the 20261201060000 body without the pledge, period
--    and fee-invoice legs and without the fee customer).
-- 2. The business plan's and the fee invoice's RPCs are dropped.
-- 3. The tables and columns are dropped. wallet_*.fee_collected stays (it
--    tells a refund whether an application fee came with the charge).
-- 4. bill-fees stays unscheduled (MESITA-5418 already did it).

select cron.unschedule('bill-fees')
where exists (select 1 from cron.job where jobname = 'bill-fees');

-- ── 1. What stays, rewritten ─────────────────────────────────────────────

create or replace function public.place_manual_premier_recompute()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if current_setting('mesita.premier_batch', true) = 'on' then
    return null;
  end if;
  perform public.recompute_place_boost(coalesce(new.place_id, old.place_id));
  return null;
end;
$function$;

create or replace function public.premier_add_days(p_place_id uuid, p_tier smallint, p_days integer, p_source text, p_by text, p_request_id text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_state public.place_state;
  v_queued interval;
  v_id uuid;
begin
  if p_tier is null or p_tier not between 1 and 2 then
    return jsonb_build_object('result', 'refused', 'code', 'tier_invalid');
  end if;
  if p_days is null or p_days not between 1 and 366 then
    return jsonb_build_object('result', 'refused', 'code', 'days_invalid');
  end if;
  if p_source is null or p_source not in ('admin', 'code', 'purchase') then
    raise exception 'premier_add_days: source must be admin, code or purchase, got %', p_source using errcode = 'P0001';
  end if;
  if p_request_id is null or p_request_id = '' then
    raise exception 'premier_add_days: request_id is required' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_place_id::text));

  if exists (select 1 from public.place_manual_premier
              where place_id = p_place_id and request_id = p_request_id) then
    return jsonb_build_object('result', 'ok', 'replayed', true) || public.premier_refill_ends(p_place_id);
  end if;

  select state into v_state from public.places where id = p_place_id;
  if not found then
    return jsonb_build_object('result', 'refused', 'code', 'not_found');
  end if;
  if v_state = 'archived' then
    return jsonb_build_object('result', 'refused', 'code', 'archived');
  end if;
  if v_state = 'paused' then
    return jsonb_build_object('result', 'refused', 'code', 'unlisted');
  end if;

  select coalesce(sum(ends_at - greatest(starts_at, now())), interval '0')
    into v_queued
    from public.place_manual_premier
   where place_id = p_place_id and ends_at > now() and ends_at > starts_at;
  if v_queued + make_interval(days => p_days) > interval '366 days' then
    return jsonb_build_object('result', 'refused', 'code', 'cap_reached');
  end if;

  perform set_config('mesita.premier_batch', 'on', true);

  -- created_at is the grant order; clock time keeps two adds in one
  -- transaction in the order they were made.
  insert into public.place_manual_premier (place_id, tier, starts_at, ends_at, source, granted_by, request_id, created_at)
  values (p_place_id, p_tier, now(), now(), p_source, p_by, p_request_id, clock_timestamp())
  returning id into v_id;

  perform public.premier_restack(p_place_id, v_id, make_interval(days => p_days));

  perform set_config('mesita.premier_batch', 'off', true);
  perform public.recompute_place_boost(p_place_id);

  return jsonb_build_object('result', 'ok', 'replayed', false) || public.premier_refill_ends(p_place_id);
end;
$function$;

create or replace function public.premier_refill_check(p_place_id uuid, p_tier smallint, p_days integer)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_state public.place_state;
  v_level smallint;
  v_name text;
  v_queued interval;
  v_tail timestamptz;
  v_code text;
begin
  if p_tier is null or p_tier not between 1 and 2 then
    return jsonb_build_object('result', 'refused', 'code', 'tier_invalid');
  end if;
  if p_days is null or p_days not between 1 and 366 then
    return jsonb_build_object('result', 'refused', 'code', 'days_invalid');
  end if;

  select p.state, p.boost_tier, pp.name into v_state, v_level, v_name
    from public.places p
    left join public.place_profiles pp on pp.id = p.id
   where p.id = p_place_id;
  if not found then
    return jsonb_build_object('result', 'refused', 'code', 'not_found');
  end if;

  select coalesce(sum(ends_at - greatest(starts_at, now())), interval '0'),
         max(ends_at) filter (where tier >= p_tier)
    into v_queued, v_tail
    from public.place_manual_premier
   where place_id = p_place_id and ends_at > now() and ends_at > starts_at;

  v_code := case
    when v_state = 'archived' then 'archived'
    when v_state = 'paused' then 'unlisted'
    when v_queued + make_interval(days => p_days) > interval '366 days' then 'cap_reached'
  end;

  return jsonb_build_object(
    'result', case when v_code is null then 'ok' else 'refused' end,
    'level', coalesce(v_level, 0),
    'name', v_name,
    'already', coalesce(v_level, 0) >= p_tier,
    'until', greatest(coalesce(v_tail, now()), now()) + make_interval(days => p_days))
    || case when v_code is null then '{}'::jsonb else jsonb_build_object('code', v_code) end;
end;
$function$;

-- The level is the running Upgrade days' tier, nothing else.
create or replace function public.recompute_place_boost(p_place_id uuid)
 returns smallint
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_tier smallint;
begin
  v_tier := coalesce(public.premier_manual_tier(p_place_id), 0);

  update public.places
     set boost_tier = v_tier
   where id = p_place_id
     and boost_tier is distinct from v_tier;

  return v_tier;
end;
$function$;

create or replace function public.recompute_due_place_boosts()
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  r record;
  n integer := 0;
begin
  for r in
    select id as place_id from public.places where boost_tier > 0
    union
    select place_id from public.place_manual_premier
     where starts_at > now() - interval '70 minutes'
  loop
    perform public.recompute_place_boost(r.place_id);
    n := n + 1;
  end loop;
  return n;
end;
$function$;

create or replace function public.admin_reset_database()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'auth'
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
      'place_tags',
      'consumer_code_counter'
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
    select 'pay_tabs', id::text, status, created_at
      from public.pay_tabs
     where livemode is true
       and (status = 'paying'
        or (status in ('waiting_bill', 'billed') and expires_at > now()))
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
  live_rows := '[]'::jsonb;
  for live_table in
    select c.table_name
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name
     where c.table_schema = 'public'
       and c.column_name = 'livemode'
       and t.table_type = 'BASE TABLE'
     order by c.table_name
  loop
    execute format(
      'select coalesce(jsonb_agg(jsonb_build_object(''table'', %L, ''id'', '
        || 'coalesce(j->>''stripe_account_id'', j->>''stripe_customer'', j->>''id'', ''?''))), ''[]''::jsonb) '
        || 'from (select to_jsonb(x) as j from public.%I x where x.livemode is true limit 5) s',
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
      select pc.stripe_customer as customer_id from public.premier_customers pc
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
    execute format(
      'truncate table %s restart identity cascade',
      array_to_string(wipe_tables, ', ')
    );
  end if;

  update public.consumer_code_counter set next_value = 0 where id = 1;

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

-- ── 2. The business plan's and the fee invoice's RPCs ────────────────────

drop trigger if exists place_premier_periods_recompute on public.place_premier_periods;
drop function if exists public.place_premier_periods_recompute();
drop function if exists public.premier_claim(uuid, uuid, text, text, integer, integer, integer, integer, text, text, text, boolean);
drop function if exists public.premier_settle(uuid, text, text);
drop function if exists public.premier_make_payer(uuid, text);
drop function if exists public.premier_begin_renewal(uuid);
drop function if exists public.premier_early_window(uuid, smallint);
drop function if exists public.premier_run_end(uuid, smallint);
drop function if exists public.premier_interval_end(timestamptz, text, integer);
drop function if exists public.premier_cover_paid(uuid);
drop function if exists public.premier_end_mesita_days(uuid, text);
drop function if exists public.premier_tier_rank(text);
drop function if exists public.place_fee_claim(uuid, boolean, text, integer, integer, interval);
drop function if exists public.place_fee_invoice_set(uuid, text, text, text, text, timestamptz, timestamptz, text);

-- ── 3. The tables and columns ────────────────────────────────────────────

drop table if exists public.place_fee_lines;
drop table if exists public.place_fee_invoices;
drop table if exists public.place_premier_periods;
drop table if exists public.place_backings;

alter table public.place_payment_accounts
  drop column if exists fee_hold,
  drop column if exists fee_hold_at,
  drop column if exists fee_customer_id;
alter table public.wallet_payments drop column if exists fee_billed_cents;
alter table public.wallet_purchases drop column if exists fee_billed_cents;

-- ── 4. Proof ─────────────────────────────────────────────────────────────

do $$
declare
  v_left text;
begin
  select string_agg(t, ', ') into v_left
    from unnest(array['public.place_backings', 'public.place_premier_periods',
                      'public.place_fee_invoices', 'public.place_fee_lines']) t
   where to_regclass(t) is not null;
  if v_left is not null then
    raise exception 'MESITA-5423: still here: %', v_left;
  end if;
  select string_agg(p.oid::regprocedure::text, ', ') into v_left
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prosrc ~ '(place_backings|place_premier_periods|place_fee_invoices|place_fee_lines|fee_hold|fee_customer_id|fee_billed_cents|premier_(claim|settle|make_payer|begin_renewal|early_window|run_end|interval_end|cover_paid|end_mesita_days|tier_rank)\M)';
  if v_left is not null then
    raise exception 'MESITA-5423: a function still names a dropped object: %', v_left;
  end if;
  if exists (select 1 from cron.job where jobname = 'bill-fees') then
    raise exception 'MESITA-5423: bill-fees is still scheduled';
  end if;
end $$;
