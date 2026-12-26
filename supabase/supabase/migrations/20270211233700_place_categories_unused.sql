-- MESITA-7997, 1 of 2: nothing reads place_categories any more. The drop is the
-- next migration.
--
-- The table holds one row, 'undefined'. internal.places_taxonomy() looked a
-- category up in it only to let that word through; it now compares the word.
-- new.category is never null there: the first statement turns null or blank
-- into 'undefined', so the comparison is never null either.
--
-- Truth table, old and new predicate side by side on production, read-only,
-- 2026-12-26 (12 inputs below, the 175 allowed slugs and every category a place
-- holds: 192 inputs, 0 differ):
--   input                        stored        before    after
--   null, '', '   '              'undefined'   accepted  accepted
--   'undefined'                  'undefined'   accepted  accepted
--   'mexican_restaurant'         as given      accepted  accepted
--   'Undefined', ' undefined ',
--   'undefined' + newline, tab,
--   ' mexican_restaurant'        -             refused   refused
--   'not_a_google_type',
--   'fine_dining'                -             refused   refused
--
-- public.admin_reset_database() no longer asks for the table among the required
-- survivors, nor calls its seed. Nothing else in either body changes; owner and
-- grants stay (create or replace).
--
-- Rollback: a follow-up migration runs the two old definitions, verbatim (they
-- need the table: undo 2 of 2 first).
--
--   CREATE OR REPLACE FUNCTION internal.places_taxonomy()
--    RETURNS trigger
--    LANGUAGE plpgsql
--    SET search_path TO 'public'
--   AS $function$
--   begin
--     if new.category is null or btrim(new.category) = '' then
--       new.category := 'undefined';
--     end if;
--     if tg_op = 'INSERT' or new.category is distinct from old.category then
--       if not exists (select 1 from public.catalog_membership c where c.slug = new.category)
--          and not exists (select 1 from public.place_categories c where c.slug = new.category)
--       then
--         raise exception 'unknown category %', new.category;
--       end if;
--     end if;
--     if tg_op = 'INSERT' or new.tags is distinct from old.tags then
--       if exists (
--         select 1
--           from unnest(coalesce(new.tags, '{}'::text[])) as tag(slug)
--          where not exists (select 1 from public.place_tags pt where pt.slug = tag.slug)
--       ) then
--         raise exception 'unknown tag';
--       end if;
--     end if;
--     if new.family_keys is not null and cardinality(new.family_keys) = 0 then
--       new.family_keys := null;
--     end if;
--     if tg_op = 'INSERT' or new.family_keys is distinct from old.family_keys then
--       if cardinality(new.family_keys) > 7 then
--         raise exception 'at most seven families';
--       end if;
--       if exists (
--         select 1 from unnest(coalesce(new.family_keys, '{}'::text[])) as f(slug)
--          where f.slug = 'undefined'
--             or not exists (select 1 from public.place_families pf where pf.slug = f.slug)
--       ) then
--         raise exception 'unknown family';
--       end if;
--     end if;
--     return new;
--   end;
--   $function$;
--
--   CREATE OR REPLACE FUNCTION public.admin_reset_database()
--    RETURNS jsonb
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'pg_catalog', 'public', 'auth', 'pg_temp'
--   AS $function$
--   declare
--     keep_tables text[];
--     wipe_tables text[];
--     deleted_users bigint;
--     deleted_flow_states bigint;
--     missing_required text[];
--     open_money jsonb;
--     open_money_count bigint;
--     live_rows jsonb;
--     live_table text;
--     live_sample jsonb;
--     stripe_accounts text[];
--     stripe_customers text[];
--     prior_reset text;
--   begin
--     select coalesce(array_agg(p.table_name order by p.table_name), '{}'::text[])
--       into keep_tables
--       from public.admin_reset_preserve p;
--
--     if not ('admin_reset_preserve' = any (keep_tables)) then
--       keep_tables := keep_tables || array['admin_reset_preserve'];
--     end if;
--
--     select array_agg(r order by r) into missing_required
--       from unnest(array[
--         'app_config',
--         'super_admins',
--         'place_categories',
--         'place_families',
--         'place_tags'
--       ]) r
--      where not (r = any (keep_tables));
--     if missing_required is not null then
--       raise exception
--         'admin_reset_preserve is missing required survivor(s): %. Refusing to wipe.',
--         missing_required;
--     end if;
--
--     if not exists (select 1 from public.super_admins) then
--       raise exception
--         'super_admins is empty: the wipe would delete every auth user, including yours, and leave nobody able to re-grant admin. Refusing to wipe.';
--     end if;
--
--     -- Guard: open LIVE money. Test mode does not block (MESITA-4995).
--     -- Lists at most 50 rows; open_money_count is the total.
--     with open_rows as (
--       select 'wallet_payments' as tbl, id::text as id, status, created_at
--         from public.wallet_payments
--        where livemode is true and status in ('opening', 'open', 'needs_review')
--       union all
--       select 'wallet_purchases', id::text, status, created_at
--         from public.wallet_purchases
--        where livemode is true and status in ('opening', 'open', 'needs_review')
--       union all
--       select 'premier_refill_purchases', id::text, status, created_at
--         from public.premier_refill_purchases
--        where livemode is true and status in ('open', 'paid', 'refund_needed')
--       union all
--       -- An accepted bill holds the guest's credit until it is paid or ends.
--       select 'pay_bills', id::text, status, created_at
--         from public.pay_bills
--        where livemode is true and status = 'accepted'
--     )
--     select count(*),
--            coalesce(
--              (select jsonb_agg(jsonb_build_object('table', o.tbl, 'id', o.id, 'status', o.status)
--                                order by o.created_at desc)
--                 from (select * from open_rows order by created_at desc limit 50) o),
--              '[]'::jsonb)
--       into open_money_count, open_money
--       from open_rows;
--
--     -- Guard: live Stripe objects, in every public table with a livemode
--     -- column. Up to 5 sample ids per table (the Stripe id where the table has
--     -- one, else the row id).
--     -- MESITA-6250: place_credit_lines is an agreement, not a Stripe object, and
--     -- a checkout that never took money and carries no Stripe id strands nothing.
--     -- MESITA-7123: commerce_accounts is a record too; the money behind a live
--     -- debt is in the ledger tables, which refuse by themselves.
--     -- MESITA-6530: a preserved table is not wiped, so it strands nothing either
--     -- (platform_stripe_prices holds live Prices after pricing go-live).
--     live_rows := '[]'::jsonb;
--     for live_table in
--       select c.table_name
--         from information_schema.columns c
--         join information_schema.tables t
--           on t.table_schema = c.table_schema and t.table_name = c.table_name
--        where c.table_schema = 'public'
--          and c.column_name = 'livemode'
--          and t.table_type = 'BASE TABLE'
--          and c.table_name not in ('place_credit_lines', 'commerce_accounts')
--          and c.table_name::text <> all (keep_tables)
--        order by c.table_name
--     loop
--       execute format(
--         'select coalesce(jsonb_agg(jsonb_build_object(''table'', %L, ''id'', '
--           || 'coalesce(j->>''stripe_account_id'', j->>''stripe_customer'', j->>''id'', ''?''))), ''[]''::jsonb) '
--           || 'from (select s.j from (select to_jsonb(x) as j from public.%I x where x.livemode is true) s '
--           || 'where not ('
--           || 's.j ? ''paid_at'' and s.j ? ''status'' and s.j->>''paid_at'' is null '
--           || 'and s.j->>''status'' in (''expired'', ''failed'', ''declined'', ''cancelled'') '
--           || 'and not exists (select 1 from jsonb_each_text(s.j) e '
--           || 'where e.key ~ ''^stripe_(.+_id|customer)$'' and e.value is not null)'
--           || ') limit 5) l',
--         live_table, live_table)
--         into live_sample;
--       live_rows := live_rows || live_sample;
--     end loop;
--
--     if open_money_count > 0 or jsonb_array_length(live_rows) > 0 then
--       return jsonb_build_object(
--         'ok', false,
--         'refused', to_jsonb(array_remove(array[
--           case when open_money_count > 0 then 'open_money' end,
--           case when jsonb_array_length(live_rows) > 0 then 'livemode' end
--         ], null)),
--         'open_money', open_money,
--         'open_money_count', open_money_count,
--         'livemode_rows', live_rows
--       );
--     end if;
--
--     -- What the wipe strands in Stripe (test mode, by the guard above).
--     select coalesce(array_agg(distinct a.stripe_account_id order by a.stripe_account_id), '{}'::text[])
--       into stripe_accounts
--       from (select stripe_account_id from public.place_payment_accounts
--             union all
--             select stripe_account_id from public.place_payment_accounts_other) a
--      where a.stripe_account_id is not null;
--
--     select coalesce(array_agg(distinct s.customer_id order by s.customer_id), '{}'::text[])
--       into stripe_customers
--       from (
--         select sc.stripe_customer as customer_id from public.consumer_stripe_customers sc
--       ) s
--      where s.customer_id is not null;
--
--     select coalesce(array_agg(format('public.%I', c.relname) order by c.relname), '{}'::text[])
--       into wipe_tables
--       from pg_class c
--       join pg_namespace n on n.oid = c.relnamespace
--      where n.nspname = 'public'
--        and c.relkind in ('r', 'p')
--        and not c.relispartition
--        and c.relname <> all (keep_tables)
--        and not exists (
--          select 1 from pg_depend d
--           where d.objid = c.oid
--             and d.classid = 'pg_class'::regclass
--             and d.deptype = 'e'
--        );
--
--     if coalesce(array_length(wipe_tables, 1), 0) > 0 then
--       -- MESITA-5964: the ledger guard lets this truncate through, and only
--       -- this one. The flag goes back to what it was right after; an error
--       -- rolls it back with the (sub)transaction.
--       prior_reset := pg_catalog.current_setting('mesita.reset', true);
--       perform pg_catalog.set_config('mesita.reset', 'on', true);
--       execute format(
--         'truncate table %s restart identity cascade',
--         array_to_string(wipe_tables, ', ')
--       );
--       perform pg_catalog.set_config('mesita.reset', coalesce(prior_reset, ''), true);
--     end if;
--
--     -- Guest codes start again at 0000-0000.
--     perform setval('public.consumer_code_seq', 0, false);
--
--     perform public.seed_place_families();
--     perform public.seed_place_categories();
--     perform public.seed_place_tags();
--
--     delete from auth.users u
--     where not exists (
--       select 1
--       from public.super_admins sa
--       where (u.email is not null and lower(u.email) = lower(sa.email))
--          or (sa.user_id is not null and sa.user_id = u.id)
--     );
--     get diagnostics deleted_users = row_count;
--
--     delete from auth.flow_state f
--      where f.user_id is null
--         or not exists (select 1 from auth.users u where u.id = f.user_id);
--     get diagnostics deleted_flow_states = row_count;
--
--     return jsonb_build_object(
--       'ok', true,
--       'truncated_tables', coalesce(array_length(wipe_tables, 1), 0),
--       'preserved_tables', coalesce(array_length(keep_tables, 1), 0),
--       'deleted_auth_users', deleted_users,
--       'deleted_flow_states', deleted_flow_states,
--       'stripe_left_behind', jsonb_build_object(
--         'connected_accounts', to_jsonb(stripe_accounts),
--         'customers', to_jsonb(stripe_customers)
--       ),
--       'reset_at', now()
--     );
--   end;
--   $function$;

do $lock$ begin
  perform set_config('lock_timeout', '3s', true);
end $lock$;

CREATE OR REPLACE FUNCTION internal.places_taxonomy()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.category is null or btrim(new.category) = '' then
    new.category := 'undefined';
  end if;
  if tg_op = 'INSERT' or new.category is distinct from old.category then
    if not exists (select 1 from public.catalog_membership c where c.slug = new.category)
       and new.category <> 'undefined'
    then
      raise exception 'unknown category %', new.category;
    end if;
  end if;
  if tg_op = 'INSERT' or new.tags is distinct from old.tags then
    if exists (
      select 1
        from unnest(coalesce(new.tags, '{}'::text[])) as tag(slug)
       where not exists (select 1 from public.place_tags pt where pt.slug = tag.slug)
    ) then
      raise exception 'unknown tag';
    end if;
  end if;
  if new.family_keys is not null and cardinality(new.family_keys) = 0 then
    new.family_keys := null;
  end if;
  if tg_op = 'INSERT' or new.family_keys is distinct from old.family_keys then
    if cardinality(new.family_keys) > 7 then
      raise exception 'at most seven families';
    end if;
    if exists (
      select 1 from unnest(coalesce(new.family_keys, '{}'::text[])) as f(slug)
       where f.slug = 'undefined'
          or not exists (select 1 from public.place_families pf where pf.slug = f.slug)
    ) then
      raise exception 'unknown family';
    end if;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_reset_database()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth', 'pg_temp'
AS $function$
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
  -- MESITA-7123: commerce_accounts is a record too; the money behind a live
  -- debt is in the ledger tables, which refuse by themselves.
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
       and c.table_name not in ('place_credit_lines', 'commerce_accounts')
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
    from (select stripe_account_id from public.place_payment_accounts
          union all
          select stripe_account_id from public.place_payment_accounts_other) a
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
