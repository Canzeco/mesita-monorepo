-- MESITA-5453 7a (MESITA-5509): the consumer tables take consumer names.
--
--   premier_customers      → consumer_stripe_customers (cards, the plan and Premier)
--   guest_suspensions      → consumer_suspensions
--   guest_ticket_closures  → consumer_bill_closures
--   guest_ticket_closed()  → consumer_bill_closed()
--   consumer_code_counter  → sequence consumer_code_seq, read by consumer_code_generate()
--                            (was generate_consumer_code())
--
-- Expand half: the old table names stay one PR as pass-through views, the old
-- function names as wrappers, so the functions built from the base tree keep
-- working while the new ones deploy (contract-drops). The next PR drops them.
-- consumer_code_counter goes now: only SQL read it.

do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
  lock table public.premier_customers, public.guest_suspensions, public.guest_ticket_closures,
             public.consumer_code_counter in access exclusive mode;
end $lock$;

-- ── consumer_stripe_customers (was premier_customers) ───────────────────────

-- contract-drop-ok: unused the name stays: premier_customers is recreated below as a pass-through view with every column
alter table public.premier_customers rename to consumer_stripe_customers;
alter index public.premier_customers_pkey rename to consumer_stripe_customers_pkey;
alter index public.premier_customers_stripe_customer_key rename to consumer_stripe_customers_stripe_customer_key;
alter table public.consumer_stripe_customers
  rename constraint premier_customers_consumer_id_fkey to consumer_stripe_customers_consumer_id_fkey;
comment on table public.consumer_stripe_customers is
  'One Stripe customer per guest and mode (livemode). Cards, the plan and Premier all charge it. Was premier_customers (MESITA-5453).';

create view public.premier_customers with (security_invoker = true) as
  select * from public.consumer_stripe_customers;
revoke all on public.premier_customers from anon, authenticated;
grant select, insert, update, delete on public.premier_customers to service_role;

-- ── consumer_suspensions (was guest_suspensions) ────────────────────────────

-- contract-drop-ok: unused the name stays: guest_suspensions is recreated below as a pass-through view with every column
alter table public.guest_suspensions rename to consumer_suspensions;
alter index public.guest_suspensions_pkey rename to consumer_suspensions_pkey;
alter index public.guest_suspensions_active rename to consumer_suspensions_active;
alter table public.consumer_suspensions rename constraint guest_suspensions_closures_check to consumer_suspensions_closures_check;
alter table public.consumer_suspensions rename constraint guest_suspensions_consumer_id_fkey to consumer_suspensions_consumer_id_fkey;
alter table public.consumer_suspensions rename constraint guest_suspensions_place_id_fkey to consumer_suspensions_place_id_fkey;

create view public.guest_suspensions with (security_invoker = true) as
  select * from public.consumer_suspensions;
revoke all on public.guest_suspensions from anon, authenticated;
grant select, insert, update, delete on public.guest_suspensions to service_role;

-- ── consumer_bill_closures (was guest_ticket_closures) ──────────────────────

-- contract-drop-ok: unused the name stays: guest_ticket_closures is recreated below as a pass-through view with every column
alter table public.guest_ticket_closures rename to consumer_bill_closures;
alter index public.guest_ticket_closures_pkey rename to consumer_bill_closures_pkey;
alter index public.guest_ticket_closures_at rename to consumer_bill_closures_at;
alter index public.guest_ticket_closures_guest rename to consumer_bill_closures_guest;
alter table public.consumer_bill_closures rename constraint guest_ticket_closures_consumer_id_fkey to consumer_bill_closures_consumer_id_fkey;
alter table public.consumer_bill_closures rename constraint guest_ticket_closures_place_id_fkey to consumer_bill_closures_place_id_fkey;

create view public.guest_ticket_closures with (security_invoker = true) as
  select * from public.consumer_bill_closures;
revoke all on public.guest_ticket_closures from anon, authenticated;
grant select, insert, update, delete on public.guest_ticket_closures to service_role;

-- A guest's fifth closed bill at one place in 30 days suspends them
-- (counting from their last reinstatement).
create or replace function public.consumer_bill_closed(p_consumer_id uuid, p_place_id uuid, p_now timestamptz default now())
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  c_limit constant integer := 5;
  v_count integer;
begin
  insert into public.consumer_bill_closures (consumer_id, place_id, created_at) values (p_consumer_id, p_place_id, p_now);
  select count(*) into v_count from public.consumer_bill_closures
   where consumer_id = p_consumer_id and place_id = p_place_id and created_at > p_now - interval '30 days'
     and created_at > coalesce((select max(reinstated_at) from public.consumer_suspensions where consumer_id = p_consumer_id), '-infinity');
  if v_count < c_limit then return false; end if;
  insert into public.consumer_suspensions (consumer_id, place_id, closures, suspended_at)
  values (p_consumer_id, p_place_id, v_count, p_now)
  on conflict (consumer_id) where reinstated_at is null do nothing;
  return true;
end;
$$;
revoke all on function public.consumer_bill_closed(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.consumer_bill_closed(uuid, uuid, timestamptz) to service_role;

-- One PR: the old name answers through the new one.
create or replace function public.guest_ticket_closed(p_consumer_id uuid, p_place_id uuid, p_now timestamptz default now())
returns boolean
language sql
security definer
set search_path to 'public'
as $$ select public.consumer_bill_closed(p_consumer_id, p_place_id, p_now) $$;

-- ── consumer_code_seq (was consumer_code_counter) ───────────────────────────

-- Codes run 0000-0000 … 9999-9999. The sequence starts where the counter
-- stood; admin_reset_database restarts it at 0.
create sequence public.consumer_code_seq as bigint minvalue 0 maxvalue 99999999 no cycle
  start with 0;
select setval('public.consumer_code_seq', (select next_value from public.consumer_code_counter where id = 1), false);
revoke all on sequence public.consumer_code_seq from public, anon, authenticated;
grant usage, select, update on sequence public.consumer_code_seq to service_role;

create or replace function public.consumer_code_generate()
returns text
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_seq bigint;
  v_code text;
begin
  -- nextval raises past 99999999 (no cycle): the code space is exhausted.
  v_seq := nextval('public.consumer_code_seq');
  v_code := lpad((v_seq / 10000)::text, 4, '0') || '-' || lpad((mod(v_seq, 10000))::text, 4, '0');
  if exists (select 1 from public.consumers where code = v_code) then
    raise exception 'consumer code collision at %', v_code;
  end if;
  return v_code;
end;
$$;
revoke all on function public.consumer_code_generate() from public, anon, authenticated;
grant execute on function public.consumer_code_generate() to service_role;

-- One PR: the old name answers through the new one.
create or replace function public.generate_consumer_code()
returns text
language sql
set search_path to 'pg_catalog', 'public'
as $$ select public.consumer_code_generate() $$;

delete from public.admin_reset_preserve where table_name = 'consumer_code_counter';
-- contract-drop-ok: unused only SQL read consumer_code_counter (generate_consumer_code and admin_reset_database, both recreated here)
drop table public.consumer_code_counter;

-- ── admin_reset_database: the new names ─────────────────────────────────────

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
    execute format(
      'truncate table %s restart identity cascade',
      array_to_string(wipe_tables, ', ')
    );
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
