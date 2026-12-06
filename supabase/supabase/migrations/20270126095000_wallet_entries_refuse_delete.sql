-- MESITA-5964 — wallet_entries refuses DELETE and TRUNCATE outside the admin
-- reset.
--
-- The ledger was append-only for UPDATE only (wallet_entries_append_only,
-- MESITA-3097): a service-role DELETE, a TRUNCATE, or a TRUNCATE ... CASCADE
-- from a table it references rewrote the money ledger without a word. Now a
-- BEFORE DELETE row trigger and a BEFORE TRUNCATE statement trigger raise,
-- unless the setting mesita.reset is 'on'.
--
-- admin_reset_database turns it on in its body with set_config, right before
-- its truncate of every operational table, and puts back the prior value
-- right after; an error rolls the setting back with the transaction. A
-- function SET clause cannot carry it: Postgres refuses a SET of an
-- unregistered placeholder on a function to a non-superuser (42501), and the
-- Supabase postgres role is not one. pgTAP checks the body still calls
-- set_config('mesita.reset', ...) and that the reset empties the ledger, so a
-- later CREATE OR REPLACE that drops it fails CI.
--
-- A one-off cleanup that must delete ledger rows says so in its own
-- transaction: select set_config('mesita.reset', 'on', true); (or
-- set local mesita.reset = 'on';) before the delete.
--
-- The flag guards against mistakes, not against a database owner: anyone who
-- can run arbitrary SQL can set it. Clients and Edge Functions reach the
-- table only through PostgREST, which runs no set_config.
--
-- Additive and idempotent: a new function, two triggers (drop if exists, then
-- create), and a CREATE OR REPLACE of admin_reset_database that keeps the
-- whole body of 20261204150000_consumer_renames.sql and adds the two
-- set_config calls. No row is touched; wallet_entries has no foreign key that
-- deletes into it (every reference to it is RESTRICT or SET NULL; a SET NULL
-- runs as an UPDATE, which wallet_entries_append_only already governs), so no
-- existing path breaks.
--
-- Rollback: drop trigger wallet_entries_refuse_delete on public.wallet_entries;
--           drop trigger wallet_entries_refuse_truncate on public.wallet_entries;
--           drop function internal.wallet_entries_refuse_delete();
--           re-run admin_reset_database from 20261204150000_consumer_renames.sql.

create or replace function internal.wallet_entries_refuse_delete()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if pg_catalog.current_setting('mesita.reset', true) = 'on' then
    if tg_level = 'ROW' then
      return old;
    end if;
    return null;
  end if;
  raise exception 'wallet_entries is append-only: % refused (MESITA-5964). Write a reversal entry instead; a delete needs mesita.reset on, which admin_reset_database sets for its wipe.', tg_op
    using errcode = '55000';
end;
$function$;
revoke all on function internal.wallet_entries_refuse_delete() from public, anon, authenticated;
comment on function internal.wallet_entries_refuse_delete() is
  'MESITA-5964: refuses DELETE (row) and TRUNCATE (statement) on wallet_entries unless mesita.reset is on, which admin_reset_database sets with set_config around its truncate only.';

drop trigger if exists wallet_entries_refuse_delete on public.wallet_entries;
create trigger wallet_entries_refuse_delete
  before delete on public.wallet_entries
  for each row execute function internal.wallet_entries_refuse_delete();

drop trigger if exists wallet_entries_refuse_truncate on public.wallet_entries;
create trigger wallet_entries_refuse_truncate
  before truncate on public.wallet_entries
  for each statement execute function internal.wallet_entries_refuse_delete();

-- The reset may empty the ledger: the same body as
-- 20261204150000_consumer_renames.sql, with mesita.reset on around its truncate.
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
