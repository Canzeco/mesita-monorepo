-- MESITA-7116: the second step of MESITA-7114. The functions stopped using these
-- in #6906. Mesita makes no refunds (Pato, 2026-12-15). Gone:
--   the closed place's refund ticket (MESITA-7097): place_refunds,
--   place_refund_guests, admin_place_refund_open, admin_place_refund_update,
--   and the ledger kind closure;
--   the staff card refund behind admin-payment-refund: wallet_refund_attempts,
--   wallet_refund_begin, wallet_refund_credit, wallet_refund_outside;
--   wallet_closure_cancel, with no caller since MESITA-7097.
-- None of the three tables had a row, and no closure entry exists.
--
-- Stays: wallet_refund_purchase and wallet_refund_payment, which the Stripe
-- receiver calls when a bank dispute is lost or a place refunds a charge in
-- its own Stripe, so credit nobody paid for is taken back. A place whose
-- guests hold credit is still not deleted (credit_owed), and place_closed_reports
-- and the close and reopen actions stay.

-- ━━━ 1. The functions ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- contract-drop-ok: #6906
drop function public.admin_place_refund_open(uuid, boolean, uuid, text);
-- contract-drop-ok: #6906
drop function public.admin_place_refund_update(uuid, text, uuid, uuid, text);
-- contract-drop-ok: #6906
drop function public.wallet_refund_begin(uuid, uuid, integer, integer, uuid, boolean);
-- contract-drop-ok: #6906
drop function public.wallet_refund_credit(uuid);
-- contract-drop-ok: #6906
drop function public.wallet_refund_outside(uuid);
-- contract-drop-ok: #6906
drop function public.wallet_closure_cancel(uuid, integer);

-- ━━━ 2. What read the tables, without them ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.admin_closures(p_livemode boolean)
 returns jsonb
 language sql
 stable security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
  with held as (
    select h.place_id, h.currency, sum(h.cents)::bigint as cents
      from (select place_id, currency, amount_cents::bigint as cents from public.wallet_entries where livemode = p_livemode
            union all
            select place_id, currency, amount_cents from public.wallet_gifts where livemode = p_livemode and status = 'open') h
     group by 1, 2
  ),
  reports as (
    select r.place_id, count(*)::integer as n, min(r.created_at) as first_at
      from public.place_closed_reports r where r.answered_at is null group by 1
  ),
  seen as (
    select p.id, p.name, lower(p.currency) as currency, p.status::text as status, p.business_status, p.closed_at, p.closed_note,
           greatest(coalesce(h.cents, 0), 0) as owed_cents, coalesce(r.n, 0) as reports, r.first_at
      from public.places p
      left join held h on h.place_id = p.id and h.currency = lower(p.currency)
      left join reports r on r.place_id = p.id
     where p.status::text <> 'archived'
       and (p.closed_at is not null or r.place_id is not null
            or p.business_status in ('CLOSED_TEMPORARILY', 'CLOSED_PERMANENTLY'))
  )
  select jsonb_build_object(
    'check', coalesce((select jsonb_agg(jsonb_build_object(
        'place_id', id, 'place_name', name, 'currency', currency, 'status', status, 'google', business_status,
        'owed_cents', owed_cents, 'reports', reports, 'first_report_at', first_at)
        order by reports desc, owed_cents desc, name, id) from seen where closed_at is null), '[]'::jsonb),
    'closed', coalesce((select jsonb_agg(jsonb_build_object(
        'place_id', s.id, 'place_name', s.name, 'currency', s.currency, 'closed_at', s.closed_at, 'closed_note', s.closed_note,
        'owed_cents', s.owed_cents)
        order by s.closed_at desc, s.id) from seen s where s.closed_at is not null), '[]'::jsonb));
$function$;

comment on function public.admin_closures(boolean) is
  'MESITA-7097: Admin > Credit Lines > Closures. check: open places guests reported closed or Google calls closed; closed: places Mesita closed and the credit their guests hold. Read by admin-closures-list. Service role only.';

create or replace function public.admin_reopen_place(p_place_id uuid, p_admin uuid, p_note text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_place public.places%rowtype;
  v_settings record;
begin
  if p_place_id is null or p_admin is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  -- The locks admin_close_place takes, in its order: a reopen and a close at
  -- once run one after the other.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  select * into v_place from public.places where id = p_place_id for no key update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_place.closed_at is null then
    return jsonb_build_object('ok', false, 'code', 'not_closed', 'place_id', p_place_id);
  end if;

  update public.places
     set closed_at = null, closed_by = null, closed_note = null
   where id = p_place_id;

  select s.admin_vouchers_off, s.admin_pay_off into v_settings
    from public.place_settings s where s.place_id = p_place_id;

  return jsonb_build_object('ok', true, 'place_id', p_place_id, 'reopened_at', now(), 'reopened_by', p_admin,
                            'was_closed_at', v_place.closed_at, 'note', v_note,
                            'admin_vouchers_off', coalesce(v_settings.admin_vouchers_off, false),
                            'admin_pay_off', coalesce(v_settings.admin_pay_off, false));
end;
$function$;

comment on function public.admin_reopen_place(uuid, uuid, text) is
  'MESITA-5906: Mesita reopens a closed place: clears places.closed_at, closed_by and closed_note, under the locks admin_close_place takes. The place stays paused and Mesita''s two switches stay as they are (off after a close); Admin turns each back on. Answers { ok, place_id, reopened_at, reopened_by, was_closed_at, note, admin_vouchers_off, admin_pay_off } or { ok: false, code: bad_request | note_required | not_found | not_closed }. No money moves. Called by admin-place-reopen. Service role only.';

create or replace function public.place_archive(p_place_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_from text;
  v_now timestamptz := now();
  v_members integer;
  v_invites integer;
begin
  -- The same key as place_invite_accept and place_verification_approve.
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));

  select status::text into v_from from public.places where id = p_place_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_from is distinct from 'archived' then
    -- MESITA-7097: guests' credit keeps the place. Test-mode credit does not.
    if exists (select 1 from public.wallet_entries where place_id = p_place_id and livemode
                group by currency having sum(amount_cents) > 0)
       or exists (select 1 from public.wallet_gifts where place_id = p_place_id and livemode and status = 'open')
       or exists (select 1 from public.wallet_purchases
                   where place_id = p_place_id and livemode and status in ('opening', 'open')) then
      return jsonb_build_object('ok', false, 'code', 'credit_owed');
    end if;
    update public.places set status = 'archived' where id = p_place_id;
  end if;

  update public.place_members
     set revoked_at = v_now, revoked_by = 'place_archived', updated_at = v_now
   where place_id = p_place_id and revoked_at is null;
  get diagnostics v_members = row_count;

  update public.place_invites
     set revoked_at = v_now
   where place_id = p_place_id and accepted_at is null and revoked_at is null;
  get diagnostics v_invites = row_count;

  return jsonb_build_object(
    'ok', true,
    'from', v_from,
    'archived_now', v_from is distinct from 'archived',
    'members_revoked', v_members,
    'invites_revoked', v_invites
  );
end;
$function$;

comment on function public.place_archive(uuid) is
  'MESITA-6617 Places: admin-place-delete''s archive. Under the place lock (hashtext(''place_verification:''||id), as place_invite_accept) sets places.status archived unless it already is, then revokes the live team rows (revoked_by place_archived) and the open invites at one timestamp. MESITA-7097: refused while guests hold live-mode credit there (credit_owed). Answers {ok, from, archived_now, members_revoked, invites_revoked}, or {ok:false, code:not_found | credit_owed}. Service role only.';

-- admin_reset_database, without the refund attempts in its open-money guard.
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

-- ━━━ 3. The ledger and the tables ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.wallet_entries drop constraint wallet_entries_kind_chk;
alter table public.wallet_entries drop constraint wallet_entries_kind_shape_chk;
alter table public.wallet_entries add constraint wallet_entries_kind_shape_chk check (
  case kind
    when 'prepay' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
    when 'voucher' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
    when 'bonus' then amount_cents > 0 and purchase_id is not null and payment_id is null and gift_id is null
    when 'cashback' then amount_cents > 0 and bill_id is not null and purchase_id is null and payment_id is null and gift_id is null
    when 'spend' then amount_cents < 0 and payment_id is not null and purchase_id is null and gift_id is null
    when 'reversal' then amount_cents < 0 and (purchase_id is not null or payment_id is not null) and gift_id is null
    when 'refund' then amount_cents > 0 and payment_id is not null and purchase_id is null and gift_id is null
    when 'gift_out' then amount_cents < 0 and gift_id is not null and purchase_id is null and payment_id is null
    when 'gift_in' then amount_cents > 0 and gift_id is not null and purchase_id is null and payment_id is null
    when 'gift_back' then amount_cents > 0 and gift_id is not null and purchase_id is null and payment_id is null
    else false
  end);
alter table public.wallet_entries add constraint wallet_entries_kind_chk
  check (kind = any (array['prepay', 'voucher', 'bonus', 'cashback', 'spend', 'reversal', 'refund', 'gift_out', 'gift_in', 'gift_back']));
-- contract-drop-ok: #6906
alter table public.wallet_entries drop column place_refund_id;

-- contract-drop-ok: #6906
drop table public.place_refund_guests;
-- contract-drop-ok: #6906
drop table public.place_refunds;
-- contract-drop-ok: #6906
drop table public.wallet_refund_attempts;
