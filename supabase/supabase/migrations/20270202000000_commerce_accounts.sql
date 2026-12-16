-- MESITA-7123 — A place can have several Commerce accounts over time, one of
-- them open.
--
-- The place is the big box and is never replaced. Its Commerce account is the
-- box inside it: the signature, the credit lines, the sales and the guests'
-- credit. Until now those hung from the place, so a place could have only one
-- for ever. Now the account is a row:
--
--   commerce_accounts       a place's accounts, numbered 1, 2, 3…; at most one
--                           `open`. A later step terminates one; this migration
--                           only fixes which moves are legal.
--   commerce_account_id     on loyalty_cards_contracts, place_credit_lines,
--                           wallet_purchases, wallet_entries, wallet_gifts and
--                           wallet_payments. A trigger stamps it, so no writer
--                           changes: from the row's own purchase, payment, gift
--                           or bill first, else the place's open account.
--   commerce_account_open   staff open the next one, only when the last is
--                           settled and Google says the place is operating.
--
-- Every balance, debt, limit, live line, live signature and sale counts the
-- open account only. An account that is not open is history: readable, never
-- spendable. Every signature below stays as it was, so the functions on main
-- keep running until theirs deploy.
--
-- The move: every place that already has a Stripe account, a signature, a line
-- or a money row gets account 1 and all its rows name it. No amount is written.
--
-- Rollback: re-create the functions below as they were (the newest earlier
--           migration that names each), drop the triggers, the six columns
--           and the table, and put back the two per-place unique indexes.

-- ── The table ──────────────────────────────────────────────────────────────

create table public.commerce_accounts (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id) on delete cascade,
  number integer not null check (number >= 1),
  status text not null default 'open'
    check (status in ('open', 'payment_due', 'in_collection', 'clearing', 'settled')),
  opened_at timestamptz not null default now(),
  opened_by uuid,
  terminated_at timestamptz,
  terminated_by uuid,
  terminated_role text check (terminated_role in ('owner', 'staff')),
  terminated_note text check (length(terminated_note) between 1 and 500),
  livemode boolean,
  owed_cents bigint check (owed_cents >= 0),
  owed_currency text check (owed_currency ~ '^[a-z]{3}$'),
  settled_at timestamptz,
  constraint commerce_accounts_place_number_key unique (place_id, number),
  constraint commerce_accounts_terminated_whole check (
    num_nonnulls(terminated_at, terminated_by, terminated_role, livemode, owed_cents, owed_currency)
      = case when status = 'open' then 0 else 6 end),
  constraint commerce_accounts_note_terminated check (terminated_note is null or terminated_at is not null),
  constraint commerce_accounts_settled_at_chk check ((status = 'settled') = (settled_at is not null))
);
create unique index commerce_accounts_one_open on public.commerce_accounts (place_id) where status = 'open';
alter table public.commerce_accounts enable row level security;
revoke all on table public.commerce_accounts from public, anon, authenticated;
grant all on table public.commerce_accounts to service_role;
comment on table public.commerce_accounts is
  'MESITA-7123: a place''s Commerce accounts over time, numbered from 1, at most one open. The signature, credit lines, purchases, ledger entries, gifts and payments name theirs. Setting up, Active and Paused are computed, never stored. EF-only.';
comment on column public.commerce_accounts.status is
  'MESITA-7123: open, then payment_due, in_collection, clearing, settled. Nothing returns to open (internal.commerce_accounts_guard).';
comment on column public.commerce_accounts.opened_by is
  'MESITA-7123: the staff member who opened it. Null: it opened by itself, the place''s first.';
comment on column public.commerce_accounts.livemode is
  'MESITA-7123: the Stripe mode of the fixed debt. Null while open.';
comment on column public.commerce_accounts.owed_cents is
  'MESITA-7123: what the place owes Mesita, fixed when the account is terminated. Null while open.';

create or replace function internal.commerce_accounts_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_last record;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'open' then
      raise exception 'a Commerce account is born open' using errcode = 'check_violation';
    end if;
    select a.number, a.status into v_last from public.commerce_accounts a
     where a.place_id = new.place_id order by a.number desc limit 1;
    if found and v_last.status <> 'settled' then
      raise exception 'commerce_account_not_settled: a new Commerce account needs the last one settled (it is %)', v_last.status
        using errcode = 'check_violation';
    end if;
    if new.number <> coalesce(v_last.number, 0) + 1 then
      raise exception 'a place''s Commerce accounts are numbered in order' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if (new.id, new.place_id, new.number, new.opened_at, new.opened_by)
     is distinct from (old.id, old.place_id, old.number, old.opened_at, old.opened_by) then
    raise exception 'a Commerce account''s place, number and opening never change' using errcode = 'check_violation';
  end if;
  if old.terminated_at is not null
     and (new.terminated_at, new.terminated_by, new.terminated_role, new.terminated_note, new.livemode, new.owed_cents, new.owed_currency)
         is distinct from
         (old.terminated_at, old.terminated_by, old.terminated_role, old.terminated_note, old.livemode, old.owed_cents, old.owed_currency) then
    raise exception 'a Commerce account''s termination is written once' using errcode = 'check_violation';
  end if;
  if old.settled_at is not null and new.settled_at is distinct from old.settled_at then
    raise exception 'a Commerce account is settled once' using errcode = 'check_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (
       ('open', 'payment_due'), ('open', 'settled'),
       ('payment_due', 'in_collection'), ('in_collection', 'payment_due'),
       ('payment_due', 'clearing'), ('in_collection', 'clearing'),
       ('clearing', 'settled'), ('clearing', 'payment_due')) then
    raise exception 'a Commerce account never goes from % to %', old.status, new.status using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;
revoke all on function internal.commerce_accounts_guard() from public, anon, authenticated;
create trigger commerce_accounts_guard
  before insert or update on public.commerce_accounts
  for each row execute function internal.commerce_accounts_guard();

-- An open account that signed nothing goes with its place (the cascade above);
-- rows that name an account refuse its delete (the foreign keys below), and a
-- terminated one is a record only the admin reset wipes.
create trigger commerce_accounts_refuse_delete
  before delete on public.commerce_accounts
  for each row when (old.status <> 'open') execute function internal.signed_agreements_refuse_delete();
create trigger commerce_accounts_refuse_truncate
  before truncate on public.commerce_accounts
  for each statement execute function internal.signed_agreements_refuse_delete();

-- ── Which account ──────────────────────────────────────────────────────────

create or replace function internal.commerce_account_open_id(p_place_id uuid)
 returns uuid
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select a.id from public.commerce_accounts a where a.place_id = p_place_id and a.status = 'open';
$function$;
revoke all on function internal.commerce_account_open_id(uuid) from public, anon, authenticated;
comment on function internal.commerce_account_open_id(uuid) is
  'MESITA-7123: the place''s open Commerce account, or null when it has none (never had one, or the last is terminated). The one reader every balance, debt and limit goes through.';

create or replace function internal.commerce_account_ensure(p_place_id uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_id uuid;
begin
  -- The place's money lock (wallet_open_purchase, admin_close_place): a row
  -- that needs the open account and a termination run one after the other.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  v_id := internal.commerce_account_open_id(p_place_id);
  if v_id is not null then
    return v_id;
  end if;
  if exists (select 1 from public.commerce_accounts a where a.place_id = p_place_id) then
    raise exception 'commerce_account_terminated: this place''s Commerce account is terminated'
      using errcode = 'check_violation';
  end if;
  insert into public.commerce_accounts (place_id, number) values (p_place_id, 1) returning id into v_id;
  return v_id;
end;
$function$;
revoke all on function internal.commerce_account_ensure(uuid) from public, anon, authenticated;
comment on function internal.commerce_account_ensure(uuid) is
  'MESITA-7123: the place''s open Commerce account; opens account 1 when the place never had one; raises commerce_account_terminated when the last one is terminated. Takes the place''s money lock.';

create or replace function internal.commerce_account_stamp()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_source uuid;
begin
  -- The row's own source names the account: money that lands late (a charge
  -- settled, a refund, a gift taken back) stays in the account it belongs to,
  -- open or not.
  if tg_table_name = 'wallet_entries' then
    if new.purchase_id is not null then
      select p.commerce_account_id into v_source from public.wallet_purchases p where p.id = new.purchase_id;
    elsif new.payment_id is not null then
      select p.commerce_account_id into v_source from public.wallet_payments p where p.id = new.payment_id;
    elsif new.gift_id is not null then
      select g.commerce_account_id into v_source from public.wallet_gifts g where g.id = new.gift_id;
    elsif new.bill_id is not null then
      select p.commerce_account_id into v_source from public.wallet_payments p
       where p.bill_id = new.bill_id order by p.created_at desc, p.id limit 1;
    end if;
  elsif tg_table_name = 'wallet_purchases' then
    if new.basket_lead_id is not null then
      select p.commerce_account_id into v_source from public.wallet_purchases p where p.id = new.basket_lead_id;
    end if;
  end if;

  if new.commerce_account_id is null then
    new.commerce_account_id := coalesce(v_source, internal.commerce_account_ensure(new.place_id));
  elsif v_source is null and new.commerce_account_id is distinct from internal.commerce_account_ensure(new.place_id) then
    raise exception 'commerce_account_mismatch: a new row names its place''s open Commerce account'
      using errcode = 'check_violation';
  elsif v_source is not null and new.commerce_account_id <> v_source then
    raise exception 'commerce_account_mismatch: the row and its source name different Commerce accounts'
      using errcode = 'check_violation';
  end if;
  if v_source is not null and not exists (
       select 1 from public.commerce_accounts a where a.id = v_source and a.place_id = new.place_id) then
    raise exception 'commerce_account_mismatch: the row''s source belongs to another place'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;
revoke all on function internal.commerce_account_stamp() from public, anon, authenticated;
comment on function internal.commerce_account_stamp() is
  'MESITA-7123: BEFORE INSERT on the six tables that name a Commerce account. From the row''s purchase, payment, gift or bill first, else the place''s open account (internal.commerce_account_ensure). Refuses an account of another place, one that disagrees with the source, and a new row on an account that is not open.';

create or replace function internal.commerce_account_fixed()
 returns trigger
 language plpgsql
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  raise exception '%: a row never moves to another Commerce account', tg_table_name using errcode = 'check_violation';
end;
$function$;
revoke all on function internal.commerce_account_fixed() from public, anon, authenticated;

-- ── The move: account 1 ────────────────────────────────────────────────────

alter table public.loyalty_cards_contracts add column commerce_account_id uuid references public.commerce_accounts (id) on delete restrict;
alter table public.place_credit_lines add column commerce_account_id uuid references public.commerce_accounts (id) on delete restrict;
alter table public.wallet_purchases add column commerce_account_id uuid references public.commerce_accounts (id) on delete restrict;
alter table public.wallet_entries add column commerce_account_id uuid references public.commerce_accounts (id) on delete restrict;
alter table public.wallet_gifts add column commerce_account_id uuid references public.commerce_accounts (id) on delete restrict;
alter table public.wallet_payments add column commerce_account_id uuid references public.commerce_accounts (id) on delete restrict;

create or replace function internal.commerce_accounts_backfill()
 returns integer
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_table text;
  v_opened integer;
begin
  insert into public.commerce_accounts (place_id, number, opened_at)
  select x.place_id, 1, min(x.created_at)
    from (select place_id, created_at from public.place_payment_accounts
          union all select place_id, created_at from public.place_payment_accounts_other
          union all select place_id, created_at from public.loyalty_cards_contracts where commerce_account_id is null
          union all select place_id, created_at from public.place_credit_lines where commerce_account_id is null
          union all select place_id, created_at from public.wallet_purchases where commerce_account_id is null
          union all select place_id, created_at from public.wallet_entries where commerce_account_id is null
          union all select place_id, created_at from public.wallet_gifts where commerce_account_id is null
          union all select place_id, created_at from public.wallet_payments where commerce_account_id is null) x
   where not exists (select 1 from public.commerce_accounts a where a.place_id = x.place_id)
   group by x.place_id;
  get diagnostics v_opened = row_count;
  foreach v_table in array array['loyalty_cards_contracts', 'place_credit_lines', 'wallet_purchases',
                                 'wallet_entries', 'wallet_gifts', 'wallet_payments'] loop
    -- The ledger and the signatures refuse an update; this one writes nothing
    -- but the empty column.
    execute format('alter table public.%I disable trigger user', v_table);
    execute format('update public.%I t set commerce_account_id = a.id from public.commerce_accounts a '
                   || 'where t.commerce_account_id is null and a.place_id = t.place_id and a.number = 1', v_table);
    execute format('alter table public.%I enable trigger user', v_table);
  end loop;
  return v_opened;
end;
$function$;
revoke all on function internal.commerce_accounts_backfill() from public, anon, authenticated;
comment on function internal.commerce_accounts_backfill() is
  'MESITA-7123: the move of every existing place into its Commerce account 1, run once by its migration. Writes only rows that name no account, so a second run does nothing; commerce_accounts.test.sql runs it on a ledger with the column emptied.';
select internal.commerce_accounts_backfill();

-- The trigger below fills the column for every writer that does not name it.
alter table public.loyalty_cards_contracts alter column commerce_account_id set not null;
alter table public.place_credit_lines alter column commerce_account_id set not null;
alter table public.wallet_purchases alter column commerce_account_id set not null;
alter table public.wallet_entries alter column commerce_account_id set not null;
alter table public.wallet_gifts alter column commerce_account_id set not null;
alter table public.wallet_payments alter column commerce_account_id set not null;

do $do$
declare
  v_table text;
begin
  foreach v_table in array array['loyalty_cards_contracts', 'place_credit_lines', 'wallet_purchases',
                                 'wallet_entries', 'wallet_gifts', 'wallet_payments'] loop
    -- Named after the *_owner trigger on the signature, so it runs after it:
    -- the place's verification lock first, then its money lock.
    execute format('create trigger %I before insert on public.%I for each row execute function internal.commerce_account_stamp()',
                   v_table || '_stamp_account', v_table);
    execute format('create trigger %I before update of commerce_account_id on public.%I for each row '
                   || 'when (old.commerce_account_id is distinct from new.commerce_account_id) execute function internal.commerce_account_fixed()',
                   v_table || '_account_fixed', v_table);
    execute format('comment on column public.%I.commerce_account_id is %L', v_table,
                   'MESITA-7123: the place''s Commerce account this row belongs to, stamped on insert (internal.commerce_account_stamp), never changed.');
  end loop;
end;
$do$;

create index loyalty_cards_contracts_account_idx on public.loyalty_cards_contracts (commerce_account_id);
create index place_credit_lines_account_idx on public.place_credit_lines (commerce_account_id);
create index wallet_purchases_account_idx on public.wallet_purchases (commerce_account_id);
create index wallet_entries_account_idx on public.wallet_entries (commerce_account_id, consumer_id, available_at);
create index wallet_gifts_account_idx on public.wallet_gifts (commerce_account_id);
create index wallet_payments_account_idx on public.wallet_payments (commerce_account_id);

-- One live signature and one waiting request per account. The Welcome voucher
-- stays once per guest per PLACE (wallet_purchases_welcome_once_idx): a new
-- account is not a new restaurant.
drop index public.loyalty_cards_contracts_one_live;
create unique index loyalty_cards_contracts_one_live on public.loyalty_cards_contracts (commerce_account_id) where ended_at is null;
drop index public.place_credit_lines_one_pending;
create unique index place_credit_lines_one_pending on public.place_credit_lines (commerce_account_id, livemode) where status = 'pending';

-- A place that connects Stripe starts its first account. It never opens a
-- later one: that is staff's (commerce_account_open).
create or replace function internal.place_payment_accounts_commerce_account()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if not exists (select 1 from public.commerce_accounts a where a.place_id = new.place_id) then
    perform internal.commerce_account_ensure(new.place_id);
  end if;
  return null;
end;
$function$;
revoke all on function internal.place_payment_accounts_commerce_account() from public, anon, authenticated;
create trigger place_payment_accounts_commerce_account
  after insert on public.place_payment_accounts
  for each row execute function internal.place_payment_accounts_commerce_account();

-- ── One guest's money in one account ───────────────────────────────────────

create or replace function internal.commerce_account_claims(p_consumer_id uuid, p_livemode boolean, p_now timestamptz,
                                                            p_commerce_account_id uuid default null, p_currency text default null)
 returns table(commerce_account_id uuid, place_id uuid, currency text, face_cents integer, face_pending_cents integer)
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with charges as (
    select distinct ld.commerce_account_id, dh.place_id, dh.currency, ld.stripe_payment_intent_id as payment_intent
      from public.wallet_dispute_holds dh
      join public.wallet_purchases ld on ld.id = dh.purchase_id
     where dh.consumer_id = p_consumer_id and dh.livemode = p_livemode and dh.status = 'held'
       and (p_commerce_account_id is null or ld.commerce_account_id = p_commerce_account_id)
       and (p_currency is null or dh.currency = p_currency)
  ),
  bought as (
    select c.commerce_account_id, c.place_id, c.currency, p.id, p.status,
           p.amount_cents + coalesce(p.bonus_cents, 0) - coalesce(p.uncovered_cents, 0) as standing_cents
      from charges c
      join public.wallet_purchases p
        on p.stripe_payment_intent_id = c.payment_intent
       and p.consumer_id = p_consumer_id and p.commerce_account_id = c.commerce_account_id
  )
  select b.commerce_account_id, b.place_id, b.currency,
         coalesce(sum(case when b.status in ('paid', 'partly_refunded', 'needs_review')
                           then greatest(b.standing_cents - x.reversed_cents, 0) else 0 end), 0)::integer,
         greatest(coalesce(sum(x.pending_cents), 0), 0)::integer
    from bought b
    cross join lateral (
      select coalesce(-sum(e.amount_cents) filter (where e.kind = 'reversal'), 0) as reversed_cents,
             coalesce(sum(e.amount_cents) filter (where e.available_at > p_now), 0) as pending_cents
        from public.wallet_entries e
       where e.purchase_id = b.id
    ) x
   group by b.commerce_account_id, b.place_id, b.currency;
$function$;
revoke all on function internal.commerce_account_claims(uuid, boolean, timestamptz, uuid, text) from public, anon, authenticated;
comment on function internal.commerce_account_claims(uuid, boolean, timestamptz, uuid, text) is
  'MESITA-7123: what a guest''s open disputes hold, per Commerce account. Null account: every account.';

create or replace function internal.commerce_account_balance(p_consumer_id uuid, p_commerce_account_id uuid, p_currency text,
                                                             p_livemode boolean, p_now timestamptz default now())
 returns table(available_cents integer, pending_cents integer, held_cents integer, spendable_cents integer)
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with e as (
    select
      coalesce(sum(amount_cents) filter (where available_at <= p_now), 0)::integer as available_cents,
      coalesce(sum(amount_cents) filter (where available_at > p_now), 0)::integer as pending_cents
    from public.wallet_entries
    where consumer_id = p_consumer_id and commerce_account_id = p_commerce_account_id
      and currency = p_currency and livemode = p_livemode
  ),
  h as (
    select coalesce(sum(credit_cents), 0)::integer as held_cents
    from public.wallet_payments
    where consumer_id = p_consumer_id and commerce_account_id = p_commerce_account_id
      and currency = p_currency and livemode = p_livemode
      and status in ('opening', 'open')
  ),
  c as (
    select coalesce(sum(k.face_cents), 0)::integer as face_cents,
           coalesce(sum(k.face_pending_cents), 0)::integer as face_pending_cents
    from internal.commerce_account_claims(p_consumer_id, p_livemode, p_now, p_commerce_account_id, p_currency) k
    where k.commerce_account_id = p_commerce_account_id
  ),
  d as (
    -- The hold, less the part that stands on the disputed purchases' own
    -- pending credit: what it takes from available credit.
    select (t.total_cents - least(c.face_pending_cents, t.total_cents, greatest(e.pending_cents, 0)))::integer as on_available_cents
    from e, c,
         lateral (select least(c.face_cents, greatest(e.available_cents + e.pending_cents, 0)) as total_cents) t
  )
  select e.available_cents, e.pending_cents,
         (h.held_cents + least(d.on_available_cents, greatest(e.available_cents - h.held_cents, 0)))::integer,
         greatest(e.available_cents - h.held_cents - d.on_available_cents, 0)::integer as spendable_cents
  from e, h, d;
$function$;
revoke all on function internal.commerce_account_balance(uuid, uuid, text, boolean, timestamptz) from public, anon, authenticated;
comment on function internal.commerce_account_balance(uuid, uuid, text, boolean, timestamptz) is
  'MESITA-7123: one guest''s credit in one Commerce account, open or not (one row, zeros for a null account). wallet_balance is this over the place''s open account.';

create or replace function internal.commerce_account_dispute_held(p_consumer_id uuid, p_commerce_account_id uuid, p_currency text,
                                                                  p_livemode boolean, p_now timestamptz default now())
 returns integer
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select least(
           coalesce((select sum(k.face_cents)
                       from internal.commerce_account_claims(p_consumer_id, p_livemode, p_now, p_commerce_account_id, p_currency) k
                      where k.commerce_account_id = p_commerce_account_id), 0),
           greatest(b.available_cents + b.pending_cents
                    - coalesce((select sum(wp.credit_cents) from public.wallet_payments wp
                                 where wp.consumer_id = p_consumer_id and wp.commerce_account_id = p_commerce_account_id
                                   and wp.currency = p_currency and wp.livemode = p_livemode
                                   and wp.status in ('opening', 'open')), 0), 0))::integer
    from internal.commerce_account_balance(p_consumer_id, p_commerce_account_id, p_currency, p_livemode, p_now) b;
$function$;
revoke all on function internal.commerce_account_dispute_held(uuid, uuid, text, boolean, timestamptz) from public, anon, authenticated;

create or replace function internal.commerce_account_outstanding(p_commerce_account_id uuid, p_currency text, p_livemode boolean)
 returns integer
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select (
    coalesce((select sum(amount_cents) from public.wallet_entries
               where commerce_account_id = p_commerce_account_id and currency = p_currency and livemode = p_livemode), 0)
    + coalesce((select sum(amount_cents) from public.wallet_gifts
               where commerce_account_id = p_commerce_account_id and currency = p_currency and livemode = p_livemode
                 and status = 'open'), 0)
    -- MESITA-5134: credit still being paid (price and bonus), so two buys at
    -- once both count. MESITA-5659: for the row's own pay window (NULL = the
    -- ten minutes of a row opened before the key was read) plus 20 minutes,
    -- the settle cron's margin; a row older than that is the settle cron's.
    + coalesce((select sum(amount_cents + coalesce(bonus_cents, 0)) from public.wallet_purchases
               where commerce_account_id = p_commerce_account_id and currency = p_currency and livemode = p_livemode
                 and status in ('opening', 'open')
                 and created_at > now() - make_interval(mins => coalesce(pay_window_minutes, 10) + 20)), 0)
  )::integer;
$function$;
revoke all on function internal.commerce_account_outstanding(uuid, text, boolean) from public, anon, authenticated;
comment on function internal.commerce_account_outstanding(uuid, text, boolean) is
  'MESITA-7123: the credit one Commerce account owes its guests, open or not: its ledger, its open gifts and what is being paid now. wallet_place_outstanding is this over the place''s open account.';


-- ── The place's readers: its open account ─────────────────────────────────────

create or replace function public.wallet_balance(p_consumer_id uuid, p_place_id uuid, p_currency text, p_livemode boolean, p_now timestamp with time zone default now())
 returns table(available_cents integer, pending_cents integer, held_cents integer, spendable_cents integer)
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select b.available_cents, b.pending_cents, b.held_cents, b.spendable_cents
    from internal.commerce_account_balance(p_consumer_id, internal.commerce_account_open_id(p_place_id), p_currency, p_livemode, p_now) b;
$function$;

create or replace function public.wallet_balances(p_consumer_id uuid, p_livemode boolean, p_now timestamp with time zone default now())
 returns table(place_id uuid, currency text, available_cents integer, pending_cents integer, held_cents integer, spendable_cents integer)
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with e as (
    select we.place_id, we.currency,
      coalesce(sum(we.amount_cents) filter (where we.available_at <= p_now), 0)::integer as available_cents,
      coalesce(sum(we.amount_cents) filter (where we.available_at > p_now), 0)::integer as pending_cents
    from public.wallet_entries we
    join public.commerce_accounts a on a.id = we.commerce_account_id and a.status = 'open'
    where we.consumer_id = p_consumer_id and we.livemode = p_livemode
    group by we.place_id, we.currency
  ),
  h as (
    select wp.place_id, wp.currency, coalesce(sum(wp.credit_cents), 0)::integer as held_cents
    from public.wallet_payments wp
    join public.commerce_accounts a on a.id = wp.commerce_account_id and a.status = 'open'
    where wp.consumer_id = p_consumer_id and wp.livemode = p_livemode
      and wp.status in ('opening', 'open')
    group by wp.place_id, wp.currency
  ),
  j as (
    select coalesce(e.place_id, h.place_id) as place_id, coalesce(e.currency, h.currency) as currency,
           coalesce(e.available_cents, 0) as available_cents, coalesce(e.pending_cents, 0) as pending_cents,
           coalesce(h.held_cents, 0) as bill_cents
    from e full join h on h.place_id = e.place_id and h.currency = e.currency
  )
  select j.place_id, j.currency, j.available_cents, j.pending_cents,
         (j.bill_cents + least(d.on_available_cents, greatest(j.available_cents - j.bill_cents, 0)))::integer,
         greatest(j.available_cents - j.bill_cents - d.on_available_cents, 0)::integer
  from j
  left join public.wallet_dispute_claims(p_consumer_id, p_livemode, p_now) k
         on k.place_id = j.place_id and k.currency = j.currency
  cross join lateral (
    select least(coalesce(k.face_cents, 0), greatest(j.available_cents + j.pending_cents, 0)) as total_cents) t
  cross join lateral (
    select (t.total_cents - least(coalesce(k.face_pending_cents, 0), t.total_cents, greatest(j.pending_cents, 0)))::integer as on_available_cents) d;
$function$;

create or replace function public.wallet_dispute_claims(p_consumer_id uuid, p_livemode boolean, p_now timestamp with time zone default now(), p_place_id uuid default NULL::uuid, p_currency text default NULL::text)
 returns table(place_id uuid, currency text, face_cents integer, face_pending_cents integer)
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select k.place_id, k.currency, k.face_cents, k.face_pending_cents
    from internal.commerce_account_claims(p_consumer_id, p_livemode, p_now, internal.commerce_account_open_id(p_place_id), p_currency) k
    join public.commerce_accounts a on a.id = k.commerce_account_id and a.status = 'open'
   where p_place_id is null or k.place_id = p_place_id;
$function$;

create or replace function public.wallet_dispute_held(p_consumer_id uuid, p_place_id uuid, p_currency text, p_livemode boolean, p_now timestamp with time zone default now())
 returns integer
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select internal.commerce_account_dispute_held(p_consumer_id, internal.commerce_account_open_id(p_place_id), p_currency, p_livemode, p_now);
$function$;

create or replace function public.wallet_place_outstanding(p_place_id uuid, p_currency text, p_livemode boolean)
 returns integer
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  -- MESITA-6213: money tables hold lower case only. Any other spelling would
  -- match no row and answer 0, overstating the place's credit room.
  if p_currency is null or p_currency !~ '^[a-z]{3}$' then
    raise exception 'wallet_place_outstanding: currency must be a lower-case ISO 4217 code, got %', coalesce(p_currency, 'null')
      using errcode = '22023';
  end if;
  return internal.commerce_account_outstanding(internal.commerce_account_open_id(p_place_id), p_currency, p_livemode);
end;
$function$;

create or replace function public.place_credit_lines_live(p_place_id uuid, p_livemode boolean)
 returns setof place_credit_lines
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select l.*
    from public.place_credit_lines l
    join public.places p on p.id = l.place_id
    join public.commerce_accounts a on a.id = l.commerce_account_id and a.status = 'open'
   where l.place_id = p_place_id
     and l.livemode = p_livemode
     and l.status = 'approved'
     and l.accepted_at is not null
     and l.ended_at is null
     and l.currency = lower(p.currency)
   order by l.signed_at, l.id;
$function$;

create or replace function public.place_credit_room_batch(p_place_ids uuid[], p_livemode boolean)
 returns table(place_id uuid, currency text, outstanding_cents bigint, limit_cents bigint)
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select p.id,
         lower(p.currency),
         public.wallet_place_outstanding(p.id, lower(p.currency), p_livemode)::bigint,
         case when exists (select 1 from public.loyalty_cards_contracts c
                            where c.commerce_account_id = internal.commerce_account_open_id(p.id) and c.ended_at is null and not c.owner_current)
              then 0::bigint
              else (public.place_credit_limit_info(p.id, p_livemode) ->> 'limit_cents')::bigint
         end
    from public.places p
   where p.id = any(coalesce(p_place_ids, '{}'::uuid[]));
$function$;

create or replace function internal.wallet_entry_link_lines(p_entry wallet_entries)
 returns void
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_left bigint := abs(p_entry.amount_cents);
  v_take bigint;
  r record;
begin
  -- A gift moves credit between two guests; the place owes the same.
  if p_entry.kind in ('gift_out', 'gift_in', 'gift_back') then
    return;
  end if;
  -- MESITA-7123: the lines of the entry's own Commerce account.
  -- One entry at a time per place, and never while a buy reads the limit.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_entry.place_id::text, 0));
  if exists (select 1 from public.wallet_entry_lines k where k.entry_id = p_entry.id) then
    return;
  end if;

  if p_entry.amount_cents > 0 then
    -- Issuance: the oldest live line with room (MESITA-6751: accepted only).
    for r in
      select l.id,
             l.local_cents - coalesce((select sum(k.amount_cents) from public.wallet_entry_lines k where k.line_id = l.id), 0) as room_cents
        from public.place_credit_lines l
       where l.commerce_account_id = p_entry.commerce_account_id
         and l.livemode = p_entry.livemode
         and l.currency = p_entry.currency
         and l.status = 'approved'
         and l.accepted_at is not null
         and l.ended_at is null
       order by l.signed_at, l.id
    loop
      exit when v_left = 0;
      v_take := least(v_left, greatest(r.room_cents, 0));
      if v_take > 0 then
        insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, v_take);
        v_left := v_left - v_take;
      end if;
    end loop;
    if v_left > 0 then
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, v_left);
    end if;
  else
    -- A spend or a reversal: the oldest line that is owed, ended or not.
    for r in
      select l.id, b.owed_cents
        from public.place_credit_lines l
        cross join lateral (select coalesce(sum(k.amount_cents), 0) as owed_cents
                              from public.wallet_entry_lines k where k.line_id = l.id) b
       where l.commerce_account_id = p_entry.commerce_account_id
         and l.livemode = p_entry.livemode
         and l.currency = p_entry.currency
         and b.owed_cents > 0
       order by l.signed_at, l.id
    loop
      exit when v_left = 0;
      v_take := least(v_left, r.owed_cents);
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, -v_take);
      v_left := v_left - v_take;
    end loop;
    if v_left > 0 then
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, -v_left);
    end if;
  end if;
end;
$function$;

create or replace function public.place_money_summary(p_place_id uuid, p_from timestamp with time zone, p_to timestamp with time zone, p_livemode boolean, p_before timestamp with time zone default NULL::timestamp with time zone, p_before_id uuid default NULL::uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_received bigint;
  v_fee bigint;
  v_tips bigint;
  v_available bigint;
  v_pending bigint;
  v_share jsonb;
  v_rows jsonb;
  v_next jsonb;
begin
  with pu as (
    select amount_cents - refunded_cents as received, application_fee_cents - fee_refunded_cents as fee, 0 as tips
      from public.wallet_purchases
     where place_id = p_place_id and livemode = p_livemode and paid_at is not null
       and created_at >= p_from and created_at < p_to
  ), py as (
    select card_cents - (refunded_cents - tip_refunded_cents)
             + case when outside_cents > 0 and status not in ('refunded', 'needs_review') then outside_cents else 0 end
             as received,
           application_fee_cents - fee_refunded_cents as fee,
           case when outside_cents > 0 or part = 'outside' then 0 else tip_cents - tip_refunded_cents end as tips
      from public.wallet_payments
     where place_id = p_place_id and livemode = p_livemode and paid_at is not null
       and created_at >= p_from and created_at < p_to
  ), al as (select * from pu union all select * from py)
  select coalesce(sum(received), 0), coalesce(sum(fee), 0), coalesce(sum(tips), 0)
    into v_received, v_fee, v_tips
    from al;

  select coalesce(sum(amount_cents) filter (where available_at <= now()), 0),
         coalesce(sum(amount_cents) filter (where available_at > now()), 0)
    into v_available, v_pending
    from public.wallet_entries
   -- MESITA-7123: what guests hold in the open Commerce account; the dated
   -- figures and the rows stay the place's whole history.
   where commerce_account_id = (select internal.commerce_account_open_id(p_place_id)) and livemode = p_livemode;

  -- One bill per charge or bill: a bill's payment rows are one bill.
  with bills as (
    select coalesce(bill_id, id) as bill, bool_or(confirmed_by = 'waiter') as received
      from public.wallet_payments
     where place_id = p_place_id and livemode = p_livemode and paid_at is not null
       and (charge_amount_cents is not null or bill_id is not null)
       and created_at >= p_from and created_at < p_to
     group by coalesce(bill_id, id)
  )
  select jsonb_build_object('received', count(*) filter (where received), 'total', count(*))
    into v_share
    from bills;

  with r as (
    select 'voucher'::text as kind, p.id, p.created_at, p.paid_at, p.status, p.voucher, null::text as ticket,
           p.amount_cents as amount_cents, 0 as credit_cents, p.amount_cents as card_cents, 0 as tip_cents,
           p.refunded_cents, p.consumer_id,
           null::text as confirmed_by, 0 as outside_cents, null::integer as charge_amount_cents,
           null::uuid as bill_id, null::text as part
      from public.wallet_purchases p
     where p.place_id = p_place_id and p.livemode = p_livemode and p.paid_at is not null
       and p.created_at >= p_from and p.created_at < p_to
    union all
    select 'payment'::text, y.id, y.created_at, y.paid_at, y.status, null::text, y.ticket,
           y.amount_cents + y.tip_cents, y.credit_cents, y.card_cents, y.tip_cents,
           y.refunded_cents + y.credit_refunded_cents, y.consumer_id,
           y.confirmed_by, y.outside_cents, y.charge_amount_cents,
           y.bill_id, y.part
      from public.wallet_payments y
     where y.place_id = p_place_id and y.livemode = p_livemode and y.paid_at is not null
       and y.created_at >= p_from and y.created_at < p_to
  ), page as (
    select r.* from r
     where p_before is null
        or r.created_at < p_before
        or (p_before_id is not null and r.created_at = p_before and r.id < p_before_id)
     order by r.created_at desc, r.id desc
     limit 51
  ), named as (
    select page.*,
           row_number() over (order by page.created_at desc, page.id desc) as n,
           coalesce(nullif(btrim(c.full_name), ''), nullif(btrim(c.first_name), '')) as guest_name,
           u.email as guest_email
      from page
      left join public.consumers c on c.id = page.consumer_id
      left join auth.users u on u.id = page.consumer_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', kind, 'id', id, 'created_at', created_at, 'paid_at', paid_at, 'status', status,
           'voucher', voucher, 'ticket', ticket, 'amount_cents', amount_cents, 'credit_cents', credit_cents,
           'card_cents', card_cents, 'tip_cents', tip_cents, 'refunded_cents', refunded_cents,
           'confirmed_by', confirmed_by, 'outside_cents', outside_cents, 'charge_amount_cents', charge_amount_cents,
           'bill_id', bill_id, 'part', part,
           'guest_name', guest_name, 'guest_email', guest_email)
           order by created_at desc, id desc) filter (where n <= 50), '[]'::jsonb),
         (select jsonb_build_object('created_at', x.created_at, 'id', x.id)
            from named x where x.n = 50 and exists (select 1 from named y where y.n = 51))
    into v_rows, v_next
    from named;

  return jsonb_build_object(
    'received_cents', v_received, 'fee_cents', v_fee, 'tips_cents', v_tips,
    'available_cents', v_available, 'pending_cents', v_pending,
    'received_share', v_share,
    'rows', v_rows, 'next', v_next);
end $function$;

create or replace function public.place_customers(p_place_id uuid, p_livemode boolean, p_customer text default NULL::text, p_before jsonb default NULL::jsonb)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_owed bigint := (p_before ->> 'owed')::bigint;
  v_seen timestamptz := (p_before ->> 'last_seen')::timestamptz;
  v_key text := p_before ->> 'key';
  v_count integer;
  v_total bigint;
  v_rows jsonb;
  v_next jsonb;
begin
  with seen as (
    select t.consumer_id, coalesce(t.paid_at, t.created_at) as at
      from public.pay_bills t
     where t.place_id = p_place_id and t.livemode = p_livemode and t.consumer_id is not null and t.status = 'paid'
    union all
    select p.consumer_id, coalesce(p.paid_at, p.created_at)
      from public.wallet_payments p
     where p.place_id = p_place_id and p.livemode = p_livemode and p.consumer_id is not null and p.paid_at is not null
    union all
    select v.consumer_id, v.paid_at
      from public.wallet_purchases v
     where v.place_id = p_place_id and v.livemode = p_livemode and v.consumer_id is not null and v.paid_at is not null
    union all
    select e.consumer_id, e.created_at
      from public.wallet_entries e
     where e.place_id = p_place_id and e.livemode = p_livemode and e.consumer_id is not null
    union all
    -- A save of the place makes a customer before any visit (MESITA-4682).
    select a.consumer_id, a.created_at
      from public.place_activity a
      join public.consumers c on c.id = a.consumer_id and c.deleted_at is null
     where a.place_id = p_place_id and a.kind = 'saved' and not a.quiet
  ), people as (
    select s.consumer_id,
           public.place_customer_key(p_place_id, s.consumer_id) as key,
           max(s.at) as last_seen,
           coalesce((select sum(e.amount_cents)
                       from public.wallet_entries e
                      where e.commerce_account_id = (select internal.commerce_account_open_id(p_place_id)) and e.livemode = p_livemode
                        and e.consumer_id = s.consumer_id), 0)::bigint as owed
      from seen s
     group by s.consumer_id
  ), totals as (
    select count(*)::int as n, coalesce(sum(owed), 0)::bigint as owed from people
  ), page as (
    select p.*
      from people p
     where (p_customer is null or p.key = p_customer)
       and (p_before is null
            or p.owed < v_owed
            or (p.owed = v_owed and (p.last_seen, p.key) < (v_seen, v_key)))
     order by p.owed desc, p.last_seen desc, p.key desc
     limit 51
  ), visits as (
    select * from public.place_visit_rows(p_place_id, p_livemode)
  ), named as (
    select page.*,
           row_number() over (order by page.owed desc, page.last_seen desc, page.key desc) as n,
           coalesce(nullif(btrim(c.full_name), ''), nullif(btrim(c.first_name), '')) as guest_name,
           u.email as guest_email,
           exists (select 1 from public.place_activity a
                    where a.place_id = p_place_id and a.consumer_id = page.consumer_id
                      and a.kind = 'saved' and not a.quiet) as saved,
           (select count(*)::int from visits v
             where v.consumer_id = page.consumer_id and v.status = 'paid') as visit_count,
           (select coalesce(sum(coalesce(v.bill_cents, 0) + coalesce(v.tip_cents, 0) - v.refunded_cents), 0)::bigint
              from visits v
             where v.consumer_id = page.consumer_id and v.status = 'paid') as spent,
           (select count(*)::int from public.wallet_purchases w
             where w.place_id = p_place_id and w.livemode = p_livemode and w.consumer_id = page.consumer_id
               and w.paid_at is not null and w.status <> 'refunded') as vouchers
      from page
      left join public.consumers c on c.id = page.consumer_id
      left join auth.users u on u.id = page.consumer_id
  )
  select
    (select n from totals),
    (select owed from totals),
    coalesce(jsonb_agg(jsonb_build_object(
      'customer', n.key,
      'owed_cents', n.owed,
      'last_seen', n.last_seen,
      'guest_name', n.guest_name,
      'guest_email', n.guest_email,
      'face', public.place_guest_face(n.consumer_id),
      'saved', n.saved,
      'visits', n.visit_count,
      'spent_cents', greatest(n.spent, 0),
      'vouchers', n.vouchers
    ) order by n.n) filter (where n.n <= 50), '[]'::jsonb),
    (select jsonb_build_object('owed', x.owed, 'last_seen', x.last_seen, 'key', x.key)
       from named x where x.n = 50 and exists (select 1 from named y where y.n = 51))
    into v_count, v_total, v_rows, v_next
    from named n;

  return jsonb_build_object('count', v_count, 'owed_cents', v_total, 'rows', v_rows, 'next', v_next);
end $function$;

create or replace function public.wallet_notify_ready_credit_rows(p_livemode boolean, p_now timestamp with time zone default now(), p_window interval default '1 day'::interval)
 returns table(notification_id uuid, consumer_id uuid, place_id uuid, place_name text, amount_cents integer, currency text)
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
#variable_conflict use_column
begin
  return query
  with ready as (
    select e.consumer_id, e.place_id, e.commerce_account_id, e.currency, e.available_at,
           sum(e.amount_cents)::integer as amount_cents
      from public.wallet_entries e
      join public.commerce_accounts a on a.id = e.commerce_account_id and a.status = 'open'
     where e.livemode = p_livemode
       and e.consumer_id is not null
       and e.amount_cents > 0
       and e.available_at <= p_now
       and e.available_at > p_now - p_window
       and e.available_at > e.created_at + interval '1 minute'
     group by e.consumer_id, e.place_id, e.commerce_account_id, e.currency, e.available_at
  ),
  sized as (
    select r.*,
           least(r.amount_cents, (
             select coalesce(sum(b.amount_cents), 0)::integer
               from public.wallet_entries b
              where b.consumer_id = r.consumer_id
                and b.commerce_account_id = r.commerce_account_id
                and b.currency = r.currency
                and b.livemode = p_livemode
                and b.available_at <= p_now)) as shown_cents
      from ready r
  ),
  ins as (
    insert into public.consumer_notifications as cn (consumer_id, kind, payload)
    select s.consumer_id, 'credit_ready',
           jsonb_strip_nulls(jsonb_build_object(
             'key', concat_ws('|', s.consumer_id, s.place_id, s.currency,
                              case when p_livemode then 'live' else 'test' end,
                              extract(epoch from s.available_at)::bigint),
             'place_id', s.place_id,
             'place_name', nullif(nullif(btrim(pp.name), ''), '(unnamed)'),
             'place_photo_url', nullif(pp.photos[1], ''),
             'amount_cents', s.shown_cents,
             'currency', s.currency,
             'ready_at', s.available_at))
      from sized s
      join public.consumers c on c.id = s.consumer_id
      left join public.places pp on pp.id = s.place_id
     where s.shown_cents > 0
    on conflict ((payload ->> 'key')) where kind = 'credit_ready' do nothing
    returning cn.id, cn.consumer_id, cn.payload
  )
  select ins.id, ins.consumer_id, (ins.payload ->> 'place_id')::uuid, ins.payload ->> 'place_name',
         (ins.payload ->> 'amount_cents')::integer, ins.payload ->> 'currency'
    from ins;
end;
$function$;


-- ── The doors ─────────────────────────────────────────────────────────────────

create or replace function public.wallet_open_purchase(p_lead jsonb, p_followers jsonb, p_limit_cents bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_place uuid := (p_lead ->> 'place_id')::uuid;
  v_consumer uuid := (p_lead ->> 'consumer_id')::uuid;
  v_livemode boolean := (p_lead ->> 'livemode')::boolean;
  v_rows jsonb := jsonb_build_array(p_lead) || coalesce(p_followers, '[]'::jsonb);
  v_rules boolean := p_lead -> 'welcome_rules' = 'true'::jsonb;
  -- MESITA-5783: the buyer's phone hash, only under the Welcome rules.
  v_phone_hash text := case when p_lead -> 'welcome_rules' = 'true'::jsonb
                            then nullif(p_lead ->> 'welcome_phone_hash', '') end;
  v_units text[];
  v_twin uuid;
  v_credit bigint;
  v_outstanding bigint;
  v_account uuid;
  v_limit bigint;
  v_lead uuid;
  v_stage text := 'lead';
  v_constraint text;
  -- Nested so the cast only ever runs on digits (AND promises no order).
  v_window smallint := case
    when (p_lead ->> 'pay_window_minutes') ~ '^[0-9]{1,3}$' then
      case when (p_lead ->> 'pay_window_minutes')::integer between 5 and 120
           then (p_lead ->> 'pay_window_minutes')::smallint end
  end;
  r jsonb;
begin
  -- One buy at a time per place: the checks and the rows below cannot
  -- interleave with another buy's.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v_place::text, 0));
  -- MESITA-7123: the twin, the limit and the signature below are the open
  -- Commerce account's. Welcome is the place's: once, whatever the account.
  v_account := internal.commerce_account_open_id(v_place);
  -- The same request again: the caller resumes its own row.
  if exists (select 1 from public.wallet_purchases
              where consumer_id = v_consumer and request_id = (p_lead ->> 'request_id')::uuid) then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end if;
  -- MESITA-5746: Welcome is for a first time here. Only when the caller
  -- asks (the Welcome rules are on) and the basket holds a Welcome.
  if v_rules
     and exists (select 1 from jsonb_array_elements(v_rows) x where x ->> 'voucher' = 'voucher_welcome') then
    if exists (select 1 from public.wallet_purchases
                where consumer_id = v_consumer and place_id = v_place
                  and status not in ('expired', 'failed'))
       or exists (select 1 from public.pay_bills
                   where consumer_id = v_consumer and place_id = v_place and status = 'paid') then
      return jsonb_build_object('ok', false, 'code', 'welcome_used');
    end if;
    -- MESITA-5783: and for a first time on this phone number here, on any
    -- account.
    if v_phone_hash is not null
       and exists (select 1 from public.wallet_purchases
                    where place_id = v_place and voucher = 'voucher_welcome'
                      and welcome_phone_hash = v_phone_hash
                      and status not in ('expired', 'failed')) then
      return jsonb_build_object('ok', false, 'code', 'welcome_used');
    end if;
  end if;
  -- MESITA-5848: one open purchase per guest, place and units. The newest
  -- open twin answers; the caller resumes it.
  select array_agg(x ->> 'voucher' order by x ->> 'voucher' collate "C") into v_units
    from jsonb_array_elements(v_rows) x;
  select l.id into v_twin
    from public.wallet_purchases l
   where l.consumer_id = v_consumer
     and l.commerce_account_id = v_account
     and l.livemode = v_livemode
     and l.basket_lead_id is null
     and exists (select 1 from public.wallet_purchases o
                  where (o.id = l.id or o.basket_lead_id = l.id)
                    and (o.status in ('opening', 'open')
                         -- MESITA-5906: under review and never paid blocks
                         -- for 24 hours from the purchase, then no more.
                         or (o.status = 'needs_review' and o.paid_at is null
                             and o.created_at > now() - interval '24 hours')))
     and (select array_agg(u.voucher order by u.voucher collate "C") from public.wallet_purchases u
           where u.id = l.id or u.basket_lead_id = l.id) = v_units
   order by l.created_at desc, l.id desc
   limit 1;
  if v_twin is not null then
    return jsonb_build_object('ok', false, 'code', 'duplicate', 'purchase_id', v_twin, 'twin', true);
  end if;
  -- MESITA-5409: the limit is read here, inside the lock, so a buy that read
  -- a limit before an End cannot pass after it. The caller's value is a
  -- hint that can only lower it.
  v_limit := public.place_credit_limit(v_place, v_livemode);
  if p_limit_cents is not null then v_limit := least(v_limit, p_limit_cents); end if;
  select coalesce(sum((x ->> 'amount_cents')::bigint + coalesce((x ->> 'bonus_cents')::bigint, 0)), 0)
    into v_credit
    from jsonb_array_elements(v_rows) x;
  v_outstanding := public.wallet_place_outstanding(v_place, p_lead ->> 'currency', v_livemode);
  -- MESITA-7108: a new owner has not signed the Credit Account yet, so the
  -- place sells no credit (vouchers and bids both open here). Its lines, its
  -- switches and the credit guests hold stay as they are.
  if exists (select 1 from public.loyalty_cards_contracts c
              where c.commerce_account_id = v_account and c.ended_at is null and not c.owner_current) then
    v_limit := 0;
  end if;
  if v_limit is null or v_outstanding + v_credit > v_limit then
    return jsonb_build_object('ok', false, 'code', 'place_cap');
  end if;
  begin
    insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                         stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                         request_id, pay_source, pay_with, origin, pay_window_minutes,
                                         welcome_phone_hash)
    values ((p_lead ->> 'consumer_id')::uuid, v_place, (p_lead ->> 'amount_cents')::integer, p_lead ->> 'currency',
            'opening', v_livemode, p_lead ->> 'stripe_account_id', p_lead ->> 'voucher',
            (p_lead ->> 'bonus_cents')::integer, (p_lead ->> 'application_fee_cents')::integer,
            (p_lead ->> 'request_id')::uuid, coalesce(p_lead ->> 'pay_source', 'card'), p_lead ->> 'pay_with',
            p_lead ->> 'origin', v_window,
            case when p_lead ->> 'voucher' = 'voucher_welcome' then v_phone_hash end)
    returning id into v_lead;
    v_stage := 'follower';
    for r in select x from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x loop
      insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                           stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                           basket_lead_id, pay_source, pay_with, origin, pay_window_minutes,
                                           welcome_phone_hash)
      values ((r ->> 'consumer_id')::uuid, v_place, (r ->> 'amount_cents')::integer, r ->> 'currency',
              'opening', (r ->> 'livemode')::boolean, r ->> 'stripe_account_id', r ->> 'voucher',
              (r ->> 'bonus_cents')::integer, (r ->> 'application_fee_cents')::integer,
              v_lead, coalesce(r ->> 'pay_source', 'card'), r ->> 'pay_with', p_lead ->> 'origin', v_window,
              case when r ->> 'voucher' = 'voucher_welcome' then v_phone_hash end);
    end loop;
  exception when unique_violation then
    -- All or nothing: the block's rows are rolled back. The phone's Welcome
    -- index (MESITA-5783) is welcome_used wherever it fires; otherwise, on
    -- the lead it is the request_id (or Welcome's once index): the caller
    -- resumes; on a follower, Welcome bought meanwhile.
    get stacked diagnostics v_constraint = constraint_name;
    return jsonb_build_object('ok', false, 'code',
      case when v_constraint = 'wallet_purchases_welcome_phone_once_idx' then 'welcome_used'
           when v_stage = 'lead' then 'duplicate'
           else 'welcome_used' end);
  end;
  return jsonb_build_object('ok', true, 'purchase_id', v_lead);
end;
$function$;

create or replace function public.wallet_open_outside(p_consumer_id uuid, p_place_id uuid, p_credit_cents integer, p_outside_cents integer, p_tip_cents integer, p_currency text, p_livemode boolean, p_request_id uuid, p_proof_token text, p_ticket text, p_expires_at timestamp with time zone)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_prior public.wallet_payments;
  v_spendable integer;
  v_id uuid;
begin
  if p_outside_cents is null or p_outside_cents <= 0
     or p_credit_cents is null or p_credit_cents < 0 or p_tip_cents is null or p_tip_cents < 0 then
    return jsonb_build_object('ok', false, 'code', 'amount_required');
  end if;
  if p_consumer_id is null or p_request_id is null or p_expires_at is null then
    raise exception 'wallet_open_outside: consumer, request_id and expiry are required';
  end if;
  p_currency := lower(p_currency);

  perform public.wallet_lock(p_consumer_id, p_place_id);

  select * into v_prior from public.wallet_payments
   where consumer_id = p_consumer_id and request_id = p_request_id;
  if found then
    if v_prior.place_id <> p_place_id or v_prior.outside_cents = 0 or v_prior.livemode <> p_livemode then
      return jsonb_build_object('ok', false, 'code', 'taken', 'payment_id', v_prior.id);
    end if;
    if v_prior.paid_at is not null then
      return jsonb_build_object('ok', true, 'outcome', 'already_paid', 'payment_id', v_prior.id,
        'status', v_prior.status, 'credit_cents', v_prior.credit_cents, 'outside_cents', v_prior.outside_cents,
        'tip_cents', v_prior.tip_cents, 'currency', v_prior.currency, 'paid_at', v_prior.paid_at,
        'proof_token', v_prior.proof_token);
    end if;
    if v_prior.status in ('opening', 'open') then
      return jsonb_build_object('ok', true, 'outcome', 'in_progress', 'payment_id', v_prior.id,
        'expires_at', v_prior.expires_at);
    end if;
    -- MESITA-7123: a failed one never reopens on a Commerce account that is not open.
    if v_prior.status = 'expired'
       or (v_prior.status = 'failed' and v_prior.commerce_account_id is distinct from internal.commerce_account_open_id(p_place_id)) then
      return jsonb_build_object('ok', false, 'code', 'closed', 'payment_id', v_prior.id);
    end if;
    if v_prior.status = 'failed' then
      select b.spendable_cents into v_spendable
        from public.wallet_balance(p_consumer_id, p_place_id, p_currency, p_livemode, clock_timestamp()) b;
      if p_credit_cents > coalesce(v_spendable, 0) then
        return jsonb_build_object('ok', false, 'code', 'insufficient', 'spendable_cents', coalesce(v_spendable, 0));
      end if;
      update public.wallet_payments
         set status = 'open', credit_cents = p_credit_cents, outside_cents = p_outside_cents,
             amount_cents = p_credit_cents + p_outside_cents,
             tip_cents = p_tip_cents, expires_at = p_expires_at,
             ticket = p_ticket, proof_token = coalesce(proof_token, p_proof_token), updated_at = now()
       where id = v_prior.id;
      return jsonb_build_object('ok', true, 'outcome', 'opened', 'payment_id', v_prior.id, 'expires_at', p_expires_at);
    end if;
    return jsonb_build_object('ok', false, 'code', 'taken', 'payment_id', v_prior.id);
  end if;

  select b.spendable_cents into v_spendable
    from public.wallet_balance(p_consumer_id, p_place_id, p_currency, p_livemode, clock_timestamp()) b;
  v_spendable := coalesce(v_spendable, 0);
  if p_credit_cents > v_spendable then
    return jsonb_build_object('ok', false, 'code', 'insufficient', 'spendable_cents', v_spendable);
  end if;

  begin
    insert into public.wallet_payments (consumer_id, place_id, amount_cents, credit_cents, card_cents, outside_cents,
                                        tip_cents, currency, status, request_id, ticket,
                                        proof_token, livemode, expires_at)
    values (p_consumer_id, p_place_id, p_credit_cents + p_outside_cents, p_credit_cents, 0, p_outside_cents,
            p_tip_cents, p_currency, 'open', p_request_id, p_ticket,
            p_proof_token, p_livemode, p_expires_at)
    returning id into v_id;
  exception when unique_violation then
    select id into v_id from public.wallet_payments
     where consumer_id = p_consumer_id and request_id = p_request_id;
    return jsonb_build_object('ok', false, 'code', 'taken', 'payment_id', v_id);
  end;

  return jsonb_build_object('ok', true, 'outcome', 'opened', 'payment_id', v_id, 'expires_at', p_expires_at);
end;
$function$;

create or replace function public.wallet_send_credit(p_sender_id uuid, p_place_id uuid, p_amount_cents integer, p_currency text, p_livemode boolean, p_request_id uuid, p_token_hash text, p_max_open integer default 10, p_token_sealed text default NULL::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_prior public.wallet_gifts;
  v_spendable integer;
  v_recent integer;
  v_window integer;
  v_open integer;
  v_id uuid;
  v_at timestamptz;
  v_account uuid;
begin
  if p_amount_cents is null or p_amount_cents <= 0 then
    return jsonb_build_object('ok', false, 'code', 'amount_required');
  end if;
  if p_sender_id is null or p_request_id is null or p_token_hash is null then
    raise exception 'wallet_send_credit: sender, request_id and token_hash are required';
  end if;
  p_currency := lower(p_currency);

  perform public.wallet_lock(p_sender_id, p_place_id);
  v_account := internal.commerce_account_open_id(p_place_id);

  select * into v_prior from public.wallet_gifts
   where sender_id = p_sender_id and request_id = p_request_id;
  if found then
    if v_prior.place_id = p_place_id and v_prior.amount_cents = p_amount_cents and v_prior.livemode = p_livemode then
      return jsonb_build_object('ok', true, 'outcome', 'already_sent', 'gift_id', v_prior.id,
        'status', v_prior.status, 'amount_cents', v_prior.amount_cents, 'currency', v_prior.currency,
        'created_at', v_prior.created_at);
    end if;
    return jsonb_build_object('ok', false, 'code', 'taken', 'gift_id', v_prior.id);
  end if;

  -- A short key is drawn at random: one already used by any gift, open or
  -- closed, is never handed out again (MESITA-4390).
  if exists (select 1 from public.wallet_gifts where token_hash = p_token_hash) then
    return jsonb_build_object('ok', false, 'code', 'code_taken');
  end if;

  select count(*)::integer into v_open from public.wallet_gifts
   where sender_id = p_sender_id and commerce_account_id = v_account and status = 'open';
  if v_open >= p_max_open then
    return jsonb_build_object('ok', false, 'code', 'too_many_open', 'open', v_open);
  end if;

  -- Read at the clock, not at the transaction's start: a send that waited on
  -- the lock must see the gift_out of the one ahead of it, whose available_at
  -- is a later now() than this call's own.
  select b.spendable_cents into v_spendable
    from public.wallet_balance(p_sender_id, p_place_id, p_currency, p_livemode, clock_timestamp()) b;
  v_spendable := coalesce(v_spendable, 0);

  -- MESITA-6195: what the sender bought inside the dispute window cannot be
  -- gifted yet. A balance rule: it is subtracted from spendable, whatever
  -- the credit was spent on since.
  select coalesce((select (c.money_config ->> 'gift_dispute_window_days')::integer
                     from public.app_config c
                    where c.id = 1 and (c.money_config ->> 'gift_dispute_window_days') ~ '^[0-9]{1,4}$'), 90)
    into v_window;
  select coalesce(sum(greatest(
           p.amount_cents + coalesce(p.bonus_cents, 0) - coalesce(p.uncovered_cents, 0)
           - coalesce((select -sum(e.amount_cents) from public.wallet_entries e
                        where e.purchase_id = p.id and e.kind = 'reversal'), 0), 0)), 0)::integer
    into v_recent
    from public.wallet_purchases p
   where p.consumer_id = p_sender_id and p.commerce_account_id = v_account
     and p.currency = p_currency and p.livemode = p_livemode
     and p.status in ('paid', 'partly_refunded', 'needs_review')
     and coalesce(p.paid_at, p.created_at) > now() - make_interval(days => v_window);
  v_spendable := greatest(v_spendable - v_recent, 0);

  if p_amount_cents > v_spendable then
    return jsonb_build_object('ok', false, 'code', 'insufficient', 'spendable_cents', v_spendable);
  end if;

  insert into public.wallet_gifts (sender_id, place_id, amount_cents, currency, livemode, token_hash, token_sealed, request_id)
  values (p_sender_id, p_place_id, p_amount_cents, p_currency, p_livemode, p_token_hash, p_token_sealed, p_request_id)
  returning id, created_at into v_id, v_at;

  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, gift_id, livemode, available_at)
  values (p_sender_id, p_place_id, 'gift_out', -p_amount_cents, p_currency, v_id, p_livemode, now());

  return jsonb_build_object('ok', true, 'outcome', 'sent', 'gift_id', v_id, 'status', 'open',
    'amount_cents', p_amount_cents, 'currency', p_currency, 'created_at', v_at);
end;
$function$;

create or replace function public.wallet_claim_gift(p_token_hash text, p_recipient_id uuid, p_livemode boolean)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v public.wallet_gifts;
begin
  if p_recipient_id is null or p_token_hash is null then
    raise exception 'wallet_claim_gift: recipient and token_hash are required';
  end if;

  select * into v from public.wallet_gifts where token_hash = p_token_hash for update;
  if not found or v.livemode <> p_livemode then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;
  if v.status = 'claimed' then
    if v.recipient_id = p_recipient_id then
      return jsonb_build_object('ok', true, 'outcome', 'already_claimed', 'gift_id', v.id, 'place_id', v.place_id,
        'amount_cents', v.amount_cents, 'currency', v.currency, 'claimed_at', v.claimed_at);
    end if;
    return jsonb_build_object('ok', false, 'code', 'claimed');
  end if;
  if v.status = 'taken_back' then
    return jsonb_build_object('ok', false, 'code', 'taken_back');
  end if;
  if v.sender_id = p_recipient_id then
    return jsonb_build_object('ok', false, 'code', 'own_gift');
  end if;

  -- MESITA-7123: a gift of a Commerce account that is not open gives nothing.
  if v.commerce_account_id is distinct from internal.commerce_account_open_id(v.place_id) then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;

  perform public.wallet_lock(p_recipient_id, v.place_id);

  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, gift_id, livemode, available_at)
  values (p_recipient_id, v.place_id, 'gift_in', v.amount_cents, v.currency, v.id, v.livemode, now());

  update public.wallet_gifts
     set status = 'claimed', recipient_id = p_recipient_id, claimed_at = now()
   where id = v.id
  returning * into v;

  return jsonb_build_object('ok', true, 'outcome', 'claimed', 'gift_id', v.id, 'place_id', v.place_id,
    'amount_cents', v.amount_cents, 'currency', v.currency, 'claimed_at', v.claimed_at);
end;
$function$;

create or replace function public.wallet_take_back_gift(p_gift_id uuid, p_sender_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v public.wallet_gifts;
  p public.wallet_purchases;
  v_left integer;
  v_take integer;
  v_recovered integer := 0;
  v_now timestamptz := now();
begin
  if p_sender_id is null or p_gift_id is null then
    raise exception 'wallet_take_back_gift: gift and sender are required';
  end if;

  select * into v from public.wallet_gifts where id = p_gift_id and sender_id = p_sender_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;
  if v.status = 'taken_back' then
    return jsonb_build_object('ok', true, 'outcome', 'already_taken_back', 'gift_id', v.id,
      'amount_cents', v.amount_cents, 'currency', v.currency);
  end if;
  if v.status = 'claimed' then
    return jsonb_build_object('ok', false, 'code', 'claimed');
  end if;

  -- MESITA-6775: the purchases a refund left short, locked before
  -- wallet_lock (a refund takes its purchase row first, then wallet_lock).
  perform 1 from public.wallet_purchases
    where consumer_id = p_sender_id and commerce_account_id = v.commerce_account_id
      and currency = v.currency and livemode = v.livemode
      and uncovered_cents > 0
    order by id
    for update;

  perform public.wallet_lock(p_sender_id, v.place_id);

  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, gift_id, livemode, available_at)
  values (p_sender_id, v.place_id, 'gift_back', v.amount_cents, v.currency, v.id, v.livemode, v_now);

  -- MESITA-6775: the credit coming back first pays what a refund or a lost
  -- dispute could not take back in this Commerce account, oldest purchase first. Read
  -- after wallet_lock, so a refund that just committed is seen.
  v_left := v.amount_cents;
  for p in
    select * from public.wallet_purchases
     where consumer_id = p_sender_id and commerce_account_id = v.commerce_account_id
       and currency = v.currency and livemode = v.livemode
       and uncovered_cents > 0
     order by paid_at nulls last, created_at, id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, p.uncovered_cents);
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, reason)
    values (p_sender_id, v.place_id, 'reversal', -v_take, v.currency, p.id, v.livemode, v_now, 'gift_back');
    update public.wallet_purchases
       set uncovered_cents = uncovered_cents - v_take,
           status = case
             when status <> 'needs_review' or uncovered_cents - v_take > 0 then status
             when refunded_cents >= amount_cents then 'refunded'
             when refunded_cents > 0 then 'partly_refunded'
             else status end,
           updated_at = v_now
     where id = p.id;
    v_left := v_left - v_take;
    v_recovered := v_recovered + v_take;
  end loop;

  update public.wallet_gifts set status = 'taken_back', taken_back_at = v_now where id = v.id;

  return jsonb_build_object('ok', true, 'outcome', 'taken_back', 'gift_id', v.id,
    'amount_cents', v.amount_cents, 'currency', v.currency, 'recovered_cents', v_recovered);
end;
$function$;

create or replace function public.wallet_refund_purchase(p_purchase_id uuid, p_amount_refunded integer, p_reason text default 'refund'::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v public.wallet_purchases;
  v_new_refunded integer;
  v_delta integer;
  v_target integer;
  v_done integer;
  v_to_reverse integer;
  v_bonus_want integer;
  v_paid_want integer;
  v_bonus_rev integer := 0;
  v_paid_rev integer := 0;
  v_avail integer;
  v_reversed integer;
  v_status text;
  v_fee_refunded integer;
  v_paid_at timestamptz;
  v_credited boolean;
  v_bonus_at timestamptz;
  v_bill_held integer;
  v_now timestamptz := now();
  v_read_at timestamptz;
begin
  if p_amount_refunded is null or p_amount_refunded < 0 then
    return jsonb_build_object('ok', false, 'code', 'bad_amount');
  end if;
  if p_reason is null or p_reason not in ('refund', 'dispute_lost') then
    return jsonb_build_object('ok', false, 'code', 'bad_reason');
  end if;
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.status not in ('paid', 'refunded', 'partly_refunded', 'needs_review') then
    return jsonb_build_object('ok', false, 'code', 'not_paid');
  end if;
  v_new_refunded := least(p_amount_refunded, v.amount_cents);
  v_delta := v_new_refunded - v.refunded_cents;
  if v_delta <= 0 then
    return jsonb_build_object('ok', true, 'outcome', 'already_applied', 'refunded_cents', v.refunded_cents);
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);
  -- MESITA-6603: read the wallet at the clock, not at the transaction's
  -- start, as wallet_send_credit does: a gift_out committed by the holder of
  -- wallet_lock is dated at its own later now() and must count as spent here.
  v_read_at := greatest(v_now, clock_timestamp());

  if v.fee_collected = 'application_fee' then
    -- MESITA-5609: the charge carried Mesita's fee. What came back of it is
    -- Stripe's to say (wallet_fee_returned), never this refund's share: a
    -- refund made on the place's Stripe account and a lost dispute return
    -- none. The row is locked above, so the value read is the value kept.
    v_fee_refunded := v.fee_refunded_cents;
  else
    -- MESITA-3461: the refunded share owes no fee; a full refund owes none.
    v_fee_refunded := case
      when v.amount_cents <= 0 or v_new_refunded >= v.amount_cents then v.application_fee_cents
      else (v.application_fee_cents * v_new_refunded) / v.amount_cents end;
    v_fee_refunded := least(greatest(v.fee_refunded_cents, v_fee_refunded), v.application_fee_cents);
  end if;

  -- What should be gone in total once this refund is applied, minus what is
  -- already gone (reversed or recorded uncovered).
  v_target := v_new_refunded + (v.bonus_cents * v_new_refunded) / v.amount_cents;
  v_done := coalesce((select -sum(amount_cents) from public.wallet_entries
                       where purchase_id = v.id and kind = 'reversal'), 0) + v.uncovered_cents;
  v_to_reverse := greatest(v_target - v_done, 0);
  -- MESITA-6205: a purchase that never put credit on the ledger (needs_review
  -- on a given-up row, paid_at null) has nothing of its own to reverse. Without
  -- this the refund would take the guest's other credit at the place, or book
  -- an uncovered amount for credit that never existed. The refund is recorded
  -- (refunded_cents, status) with zero reversal and zero uncovered.
  v_credited := exists (select 1 from public.wallet_entries
                         where purchase_id = v.id and amount_cents > 0
                           and kind in ('voucher', 'prepay', 'bonus'));
  if not v_credited then
    v_to_reverse := 0;
  end if;

  -- This refund's share per part: X of what was paid, X x bonus / price of
  -- the bonus (the bonus share of the earlier refunds is already done).
  v_bonus_want := least(greatest((v.bonus_cents * v_new_refunded) / v.amount_cents
                                 - (v.bonus_cents * v.refunded_cents) / v.amount_cents, 0),
                        v.bonus_cents, v_to_reverse);
  v_paid_want := v_to_reverse - v_bonus_want;

  select min(available_at) into v_paid_at from public.wallet_entries
   where purchase_id = v.id and kind in ('voucher', 'prepay') and amount_cents > 0;
  select min(available_at) into v_bonus_at from public.wallet_entries
   where purchase_id = v.id and kind = 'bonus' and amount_cents > 0;

  -- MESITA-7123: the purchase's own Commerce account, open or not.
  select greatest(available_cents, 0) into v_avail
    from internal.commerce_account_balance(v.consumer_id, v.commerce_account_id, v.currency, v.livemode, v_read_at);
  -- MESITA-6602: credit an open or opening payment (an accepted bill) holds is
  -- spoken for: pay_bill_pay will spend it without a balance check. Landed
  -- credit reverses only out of what those holds leave; the rest is booked
  -- uncovered (needs_review) below, the same as credit the guest already spent.
  -- Only payment holds are subtracted, never the dispute hold wallet_balance
  -- also counts: that one stands on the disputed purchase, which may be this one.
  select coalesce(sum(credit_cents), 0)::integer into v_bill_held
    from public.wallet_payments
   where consumer_id = v.consumer_id and commerce_account_id = v.commerce_account_id
     and currency = v.currency and livemode = v.livemode
     and status in ('opening', 'open');
  v_avail := greatest(coalesce(v_avail, 0) - v_bill_held, 0);

  -- MESITA-5145: each part on its own. Still pending, the part's reversal
  -- lands with it (capped by this purchase's own part), so it never eats
  -- other credit and Available never dips below zero. Landed, it reverses
  -- now, capped by what is available now (after the bonus part's).
  if v_bonus_want > 0 then
    if v_bonus_at is not null and v_bonus_at > v_read_at then
      v_bonus_rev := v_bonus_want;
    else
      v_bonus_rev := least(v_bonus_want, v_avail);
      v_avail := v_avail - v_bonus_rev;
      v_bonus_at := v_now;
    end if;
    if v_bonus_rev > 0 then
      insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, reason)
      values (v.consumer_id, v.place_id, 'reversal', -v_bonus_rev, v.currency, v.id, v.livemode, v_bonus_at, p_reason);
    end if;
  end if;
  if v_paid_want > 0 then
    if v_paid_at is not null and v_paid_at > v_read_at then
      v_paid_rev := v_paid_want;
    else
      v_paid_rev := least(v_paid_want, v_avail);
      v_paid_at := v_now;
    end if;
    if v_paid_rev > 0 then
      insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at, reason)
      values (v.consumer_id, v.place_id, 'reversal', -v_paid_rev, v.currency, v.id, v.livemode, v_paid_at, p_reason);
    end if;
  end if;
  v_reversed := v_bonus_rev + v_paid_rev;

  v_status := case
    when v.uncovered_cents + (v_to_reverse - v_reversed) > 0 then 'needs_review'
    when v_new_refunded >= v.amount_cents then 'refunded'
    else 'partly_refunded'
  end;
  update public.wallet_purchases
     set refunded_cents = v_new_refunded,
         uncovered_cents = uncovered_cents + (v_to_reverse - v_reversed),
         fee_refunded_cents = v_fee_refunded,
         status = v_status,
         -- MESITA-6205: a refund proves the payment arrived; a refunded row
         -- always carries paid_at (wallet_purchases_paid_at_chk).
         paid_at = case when v_credited then paid_at else coalesce(paid_at, v_now) end,
         updated_at = now()
   where id = v.id;

  return jsonb_build_object('ok', true, 'outcome', 'applied', 'delta_cents', v_delta,
    'reversed_cents', v_reversed, 'uncovered_cents', v_to_reverse - v_reversed, 'status', v_status,
    'bonus_reversed_cents', v_bonus_rev, 'paid_reversed_cents', v_paid_rev);
end;
$function$;

create or replace function public.wallet_dispute_hold_open(p_dispute_id text, p_payment_intent text, p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v public.wallet_purchases;
  h public.wallet_dispute_holds;
  v_face integer;
  v_before integer;
  v_amount integer;
begin
  if coalesce(p_dispute_id, '') = '' or coalesce(p_payment_intent, '') = '' then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  -- The lead first (a single purchase is its own lead).
  select * into v from public.wallet_purchases
   where stripe_payment_intent_id = p_payment_intent
   order by (basket_lead_id is null) desc, created_at, id
   limit 1;
  if not found then
    return jsonb_build_object('ok', true, 'outcome', 'no_purchase');
  end if;
  if v.consumer_id is null then
    -- A deleted account: no balance is left to hold.
    return jsonb_build_object('ok', true, 'outcome', 'no_guest', 'purchase_id', v.id);
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);

  select * into h from public.wallet_dispute_holds where stripe_dispute_id = p_dispute_id;
  if found then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'status', h.status,
      'held_cents', case when h.status = 'held' then h.amount_cents else 0 end, 'purchase_id', h.purchase_id);
  end if;

  -- The face value still standing: price plus bonus, less what a refund or
  -- an earlier lost dispute already took (reversed, or recorded uncovered).
  select coalesce(sum(greatest(
           p.amount_cents + coalesce(p.bonus_cents, 0) - coalesce(p.uncovered_cents, 0)
           - coalesce((select -sum(e.amount_cents) from public.wallet_entries e
                        where e.purchase_id = p.id and e.kind = 'reversal'), 0), 0)), 0)::integer
    into v_face
    from public.wallet_purchases p
   where p.stripe_payment_intent_id = p_payment_intent
     and p.consumer_id = v.consumer_id and p.place_id = v.place_id
     and p.status in ('paid', 'partly_refunded', 'needs_review');

  v_before := internal.commerce_account_dispute_held(v.consumer_id, v.commerce_account_id, v.currency, v.livemode, p_now);
  insert into public.wallet_dispute_holds (stripe_dispute_id, purchase_id, consumer_id, place_id, currency, livemode, amount_cents, created_at)
  values (p_dispute_id, v.id, v.consumer_id, v.place_id, v.currency, v.livemode, 0, p_now)
  returning * into h;
  v_amount := greatest(internal.commerce_account_dispute_held(v.consumer_id, v.commerce_account_id, v.currency, v.livemode, p_now) - v_before, 0);
  update public.wallet_dispute_holds set amount_cents = v_amount where id = h.id;

  raise log '[dispute-hold] %', jsonb_build_object('dispute', p_dispute_id, 'purchase_id', v.id, 'to', 'held',
    'held_cents', v_amount, 'face_cents', v_face);
  return jsonb_build_object('ok', true, 'outcome', 'held', 'held_cents', v_amount, 'face_cents', v_face, 'purchase_id', v.id);
end;
$function$;

create or replace function public.wallet_dispute_hold_close(p_dispute_id text, p_payment_intent text, p_outcome text, p_now timestamp with time zone default now())
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v public.wallet_purchases;
  h public.wallet_dispute_holds;
  v_before integer := 0;
  v_freed integer := 0;
  v_account uuid;
begin
  if coalesce(p_dispute_id, '') = '' then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_outcome is null or p_outcome not in ('released', 'ended') then
    return jsonb_build_object('ok', false, 'code', 'bad_outcome');
  end if;

  select * into h from public.wallet_dispute_holds where stripe_dispute_id = p_dispute_id;
  if found then
    if h.consumer_id is not null then
      perform public.wallet_lock(h.consumer_id, h.place_id);
    end if;
    select * into h from public.wallet_dispute_holds where id = h.id for update;
    if h.status <> 'held' then
      return jsonb_build_object('ok', true, 'outcome', 'already', 'status', h.status, 'purchase_id', h.purchase_id);
    end if;
    select p.commerce_account_id into v_account from public.wallet_purchases p where p.id = h.purchase_id;
    if h.consumer_id is not null then
      v_before := internal.commerce_account_dispute_held(h.consumer_id, v_account, h.currency, h.livemode, p_now);
    end if;
    update public.wallet_dispute_holds set status = p_outcome, closed_at = p_now where id = h.id;
    if h.consumer_id is not null then
      v_freed := greatest(v_before - internal.commerce_account_dispute_held(h.consumer_id, v_account, h.currency, h.livemode, p_now), 0);
    end if;
    raise log '[dispute-hold] %', jsonb_build_object('dispute', p_dispute_id, 'purchase_id', h.purchase_id,
      'from', 'held', 'to', p_outcome, 'freed_cents', v_freed);
    return jsonb_build_object('ok', true, 'outcome', p_outcome, 'freed_cents', v_freed, 'purchase_id', h.purchase_id);
  end if;

  -- No hold yet: the close came first.
  if coalesce(p_payment_intent, '') = '' then
    return jsonb_build_object('ok', true, 'outcome', 'no_hold');
  end if;
  select * into v from public.wallet_purchases
   where stripe_payment_intent_id = p_payment_intent
   order by (basket_lead_id is null) desc, created_at, id
   limit 1;
  if not found then
    return jsonb_build_object('ok', true, 'outcome', 'no_purchase');
  end if;
  if v.consumer_id is null then
    return jsonb_build_object('ok', true, 'outcome', 'no_guest', 'purchase_id', v.id);
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);
  insert into public.wallet_dispute_holds (stripe_dispute_id, purchase_id, consumer_id, place_id, currency, livemode,
                                           amount_cents, status, created_at, closed_at)
  values (p_dispute_id, v.id, v.consumer_id, v.place_id, v.currency, v.livemode, 0, p_outcome, p_now, p_now)
  on conflict (stripe_dispute_id) do nothing;
  if not found then
    -- An open landed between the read and the lock: close that one.
    return public.wallet_dispute_hold_close(p_dispute_id, p_payment_intent, p_outcome, p_now);
  end if;
  return jsonb_build_object('ok', true, 'outcome', p_outcome, 'freed_cents', 0, 'purchase_id', v.id);
end;
$function$;


-- ── The signature ─────────────────────────────────────────────────────────────

create or replace function public.loyalty_cards_contract_resign(p_place_id uuid, p_currency text, p_signed_by uuid, p_signed_by_email text, p_signer_role text, p_terms_version text, p_text_sha256 text, p_ip text, p_user_agent text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  perform set_config('mesita.contract_resign', 'on', true);
  -- MESITA-7108: the old owner's signature ends too, at any version, and stays
  -- as the legal record.
  update public.loyalty_cards_contracts
     set ended_at = now(), ended_by = p_signed_by,
         end_reason = case when owner_current then 'resigned:' else 'new_owner:' end || p_terms_version
   where commerce_account_id = internal.commerce_account_open_id(p_place_id) and ended_at is null and (terms_version <> p_terms_version or not owner_current);
  insert into public.loyalty_cards_contracts (place_id, currency, signed_by, signed_by_email, signer_role,
                                              terms_version, text_sha256, ip, user_agent)
  values (p_place_id, p_currency, p_signed_by, p_signed_by_email, p_signer_role,
          p_terms_version, p_text_sha256, p_ip, p_user_agent)
  returning id into v_id;
  perform set_config('mesita.contract_resign', 'off', true);
  return v_id;
end;
$function$;

create or replace function internal.loyalty_cards_contracts_end()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if new.ended_at is not null and old.ended_at is null
     and coalesce(current_setting('mesita.contract_resign', true), '') <> 'on'
     -- MESITA-7123: an older account's signature never touches the next one's switches.
     and not exists (select 1 from public.commerce_accounts a
                      join public.commerce_accounts mine on mine.id = new.commerce_account_id
                     where a.place_id = new.place_id and a.number > mine.number) then
    update public.place_settings
       set loyalty_cards = false,
           prepayments = false,
           voucher_200 = false, voucher_1000 = false, voucher_5000 = false,
           updated_at = now()
     where place_id = new.place_id;
  end if;
  return new;
end;
$function$;

create or replace function internal.place_payment_settings_loyalty_cards_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  turning_on boolean;
begin
  -- MESITA-5145: Cashback is off in the MVP. First, before any contract check.
  if new.loyalty_cards then
    raise exception 'cashback_off: Cashback is off in the MVP'
      using errcode = 'check_violation';
  end if;
  -- Checked only on the turn to On: an unrelated update never re-checks.
  if tg_op = 'INSERT' then
    turning_on := new.loyalty_cards or new.voucher_200 or new.voucher_1000 or new.voucher_5000;
  else
    turning_on := (new.loyalty_cards and not old.loyalty_cards)
               or (new.voucher_200 and not old.voucher_200)
               or (new.voucher_1000 and not old.voucher_1000)
               or (new.voucher_5000 and not old.voucher_5000);
  end if;
  if turning_on and not exists (
    select 1 from public.loyalty_cards_contracts c
     where c.commerce_account_id = internal.commerce_account_open_id(new.place_id) and c.ended_at is null
  ) then
    raise exception 'loyalty_cards_unsigned: Offers need a signed credits agreement'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

create or replace function internal.place_members_owner_changed()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_places uuid[] := '{}';
begin
  if tg_op <> 'INSERT' and old.role = 'owner' then v_places := v_places || old.place_id; end if;
  if tg_op <> 'DELETE' and new.role = 'owner' then v_places := v_places || new.place_id; end if;
  if cardinality(v_places) = 0 then return null; end if;
  -- The account's own rule recomputes both columns from the seat as it is now.
  update public.place_payment_accounts set owner_confirmed = owner_confirmed where place_id = any (v_places);
  update public.loyalty_cards_contracts c
     set owner_current = (c.owner_id is not distinct from internal.place_owner(c.place_id))
   where c.commerce_account_id in (select a.id from public.commerce_accounts a where a.place_id = any (v_places) and a.status = 'open')
     and c.ended_at is null
     and c.owner_current is distinct from (c.owner_id is not distinct from internal.place_owner(c.place_id));
  return null;
end;
$function$;


-- ── The credit lines ──────────────────────────────────────────────────────────

create or replace function public.admin_decide_credit_line(p_line_id uuid, p_action text, p_note text, p_admin uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_line public.place_credit_lines;
  v_place_currency text;
  v_charging boolean;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_before bigint;
  v_after bigint;
begin
  if p_action not in ('approve', 'reject', 'end') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is not null and length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into v_line from public.place_credit_lines where id = p_line_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  v_before := public.place_credit_limit(v_line.place_id, v_line.livemode);

  if p_action in ('approve', 'reject') then
    if v_line.status <> 'pending' then
      return jsonb_build_object('ok', false, 'code', 'not_pending', 'status', v_line.status);
    end if;
    if p_action = 'reject' and v_note is null then
      return jsonb_build_object('ok', false, 'code', 'note_required');
    end if;
    if p_action = 'approve' then
      -- MESITA-7123: a line of a terminated Commerce account is history.
      if v_line.commerce_account_id is distinct from internal.commerce_account_open_id(v_line.place_id) then
        return jsonb_build_object('ok', false, 'code', 'commerce_account_terminated');
      end if;
      select lower(currency) into v_place_currency from public.places where id = v_line.place_id;
      if v_place_currency is distinct from v_line.currency then
        return jsonb_build_object('ok', false, 'code', 'currency_mismatch',
                                  'line_currency', v_line.currency, 'place_currency', v_place_currency);
      end if;
      select exists (select 1 from public.place_payment_accounts a
                      where a.place_id = v_line.place_id and a.charges_enabled and a.livemode = v_line.livemode)
        into v_charging;
      if not v_charging then
        return jsonb_build_object('ok', false, 'code', 'stripe_not_charging');
      end if;
    end if;
    update public.place_credit_lines
       set status = case p_action when 'approve' then 'approved' else 'rejected' end,
           decided_by = p_admin, decided_at = now(), decision_note = v_note
     where id = p_line_id;
  else
    if v_line.status <> 'approved' or v_line.ended_at is not null then
      return jsonb_build_object('ok', false, 'code', 'not_approved',
                                'status', case when v_line.ended_at is not null then 'ended' else v_line.status end);
    end if;
    if v_note is null then
      return jsonb_build_object('ok', false, 'code', 'note_required');
    end if;
    update public.place_credit_lines
       set ended_at = now(), ended_by = p_admin, end_note = v_note
     where id = p_line_id;
  end if;
  v_after := public.place_credit_limit(v_line.place_id, v_line.livemode);
  return jsonb_build_object('ok', true, 'line_id', p_line_id, 'place_id', v_line.place_id,
                            'limit_before_cents', v_before, 'limit_after_cents', v_after);
end;
$function$;

create or replace function public.admin_grant_credit_line(p_place_id uuid, p_livemode boolean, p_local_cents bigint, p_note text, p_admin uuid, p_admin_email text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_currency text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_fee record;
  v_id uuid;
  v_before bigint;
begin
  if v_note is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  if p_local_cents is null or p_local_cents <= 0 or p_local_cents > 100000000000 then
    return jsonb_build_object('ok', false, 'code', 'bad_amount');
  end if;
  select lower(currency) into v_currency from public.places where id = p_place_id;
  if v_currency is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- MESITA-7123: a place whose last Commerce account is terminated has none to
  -- grant a line to; one that never had an account gets its first here.
  if internal.commerce_account_open_id(p_place_id) is null
     and exists (select 1 from public.commerce_accounts a where a.place_id = p_place_id) then
    return jsonb_build_object('ok', false, 'code', 'commerce_account_terminated');
  end if;
  v_before := public.place_credit_limit(p_place_id, p_livemode);
  -- A grant never moves the fee: it copies the newest signed line's terms.
  select l.fee_min_bps, l.fee_max_bps, l.fee_bps into v_fee
    from public.place_credit_lines_live(p_place_id, p_livemode) l
   where l.fx_source in ('ecb', 'identity')
   order by l.signed_at desc, l.id desc
   limit 1;
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_by, signed_by_email,
                                         signed_at, decided_by, decided_at, decision_note)
  values (p_place_id, p_livemode, gen_random_uuid(), null, v_currency, null, null,
          'manual', p_local_cents, coalesce(v_fee.fee_min_bps, 500), coalesce(v_fee.fee_max_bps, 500),
          coalesce(v_fee.fee_bps, 500),
          'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'),
          'approved', p_admin, p_admin_email, now(), p_admin, now(), v_note)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'line_id', v_id,
                            'limit_before_cents', v_before,
                            'limit_after_cents', public.place_credit_limit(p_place_id, p_livemode));
end;
$function$;

create or replace function public.place_credit_line_accept(p_line_id uuid, p_place_id uuid, p_livemode boolean, p_fx_rate numeric, p_fx_date date, p_fx_source text, p_local_cents bigint, p_terms_version text, p_by uuid, p_by_email text, p_ip text, p_user_agent text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_line public.place_credit_lines;
  v_place_currency text;
  v_sha text;
  v_before bigint;
begin
  select * into v_line from public.place_credit_lines
   where id = p_line_id and place_id = p_place_id and livemode = p_livemode
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- A second click (another tab, a retry) answers the acceptance on record.
  if v_line.accepted_at is not null then
    return jsonb_build_object('ok', true, 'replay', true, 'line_id', v_line.id);
  end if;
  if v_line.commerce_account_id is distinct from internal.commerce_account_open_id(v_line.place_id) then
    return jsonb_build_object('ok', false, 'code', 'commerce_account_terminated');
  end if;
  if v_line.status <> 'approved' or v_line.ended_at is not null then
    return jsonb_build_object('ok', false, 'code', 'not_approved',
                              'status', case when v_line.ended_at is not null then 'ended' else v_line.status end);
  end if;
  if v_line.fx_source not in ('ecb', 'identity') or p_fx_source is distinct from v_line.fx_source then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select lower(currency) into v_place_currency from public.places where id = v_line.place_id;
  if v_place_currency is distinct from v_line.currency then
    return jsonb_build_object('ok', false, 'code', 'currency_mismatch',
                              'line_currency', v_line.currency, 'place_currency', v_place_currency);
  end if;
  if not exists (select 1 from public.place_payment_accounts a
                  where a.place_id = v_line.place_id and a.charges_enabled and a.livemode = v_line.livemode) then
    return jsonb_build_object('ok', false, 'code', 'stripe_not_charging');
  end if;
  select sha256 into v_sha from public.credit_terms where version = p_terms_version;
  if v_sha is null or p_local_cents is null or p_local_cents <= 0 or p_fx_rate is null or p_fx_rate <= 0
     or p_fx_date is null or p_by is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  v_before := public.place_credit_limit(v_line.place_id, v_line.livemode);
  update public.place_credit_lines
     set fx_rate = p_fx_rate, fx_date = p_fx_date, fx_source = p_fx_source, local_cents = p_local_cents,
         terms_version = p_terms_version, text_sha256 = v_sha,
         accepted_at = now(), accepted_by = p_by, accepted_by_email = p_by_email,
         accepted_ip = left(p_ip, 100), accepted_user_agent = left(p_user_agent, 400)
   where id = v_line.id;
  return jsonb_build_object('ok', true, 'replay', false, 'line_id', v_line.id,
                            'limit_before_cents', v_before,
                            'limit_after_cents', public.place_credit_limit(v_line.place_id, v_line.livemode));
end;
$function$;

create or replace function public.admin_credit_lines(p_livemode boolean)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with lines as (
    select l.* from public.place_credit_lines l where l.livemode = p_livemode
  ),
  facts as (
    select p.id, lower(p.currency) as currency, p.created_at,
           pp.name as name,
           exists (select 1 from public.place_payment_accounts a
                    where a.place_id = p.id and a.charges_enabled and a.livemode = p_livemode) as stripe_charging,
           public.place_credit_limit(p.id, p_livemode) as limit_cents,
           greatest(public.wallet_place_outstanding(p.id, lower(p.currency), p_livemode)::bigint, 0) as outstanding_cents
      from public.places p
      left join public.places pp on pp.id = p.id
     where p.id in (select place_id from lines)
  ),
  -- MESITA-7123: the sales, refunds and disputes of the line's own Commerce
  -- account; the limit and the debt above are the place's open one.
  sales as (
    select w.commerce_account_id,
           coalesce(sum(w.amount_cents) filter (where w.paid_at >= now() - interval '30 days'
                                                and w.status in ('paid', 'partly_refunded', 'needs_review')), 0)::bigint as sales_30d_cents,
           count(*) filter (where w.status in ('refunded', 'partly_refunded') and w.paid_at >= now() - interval '90 days')::integer as refunds_90d,
           count(*) filter (where w.dispute_status is not null and w.disputed_at >= now() - interval '90 days')::integer as disputes_90d
      from public.wallet_purchases w
     where w.livemode = p_livemode and w.place_id in (select id from facts)
     group by w.commerce_account_id
  ),
  -- Each live line's use, once per place.
  chain as (
    select f.id as place_id, c.line_id, c.used_cents, c.remaining_cents
      from facts f
     cross join lateral public.place_credit_line_chain(f.id, p_livemode) c
  ),
  -- MESITA-5906: what the place owes that no live line holds (an ended
  -- line's balance beyond the live lines' room): outstanding less the live
  -- lines' use, so the live lines' used plus this equals outstanding.
  unlined as (
    select f.id as place_id,
           greatest(f.outstanding_cents - coalesce((select sum(c.used_cents) from chain c where c.place_id = f.id), 0), 0)::bigint as cents
      from facts f
  )
  select jsonb_build_object(
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'place_id', l.place_id, 'place_name', pl.name,
        'usd_cents', l.usd_cents, 'currency', l.currency, 'local_cents', l.local_cents,
        'fx_rate', l.fx_rate, 'fx_date', l.fx_date, 'fx_source', l.fx_source,
        'fee_min_bps', l.fee_min_bps, 'fee_max_bps', l.fee_max_bps, 'fee_bps', l.fee_bps,
        'terms_version', l.terms_version, 'status', l.status,
        'signed_at', l.signed_at, 'signed_by_email', l.signed_by_email,
        'decided_at', l.decided_at, 'decision_note', l.decision_note,
        'ended_at', l.ended_at, 'end_note', l.end_note,
        'place_currency', pl.currency, 'stripe_charging', pl.stripe_charging,
        'limit_cents', pl.limit_cents, 'outstanding_cents', pl.outstanding_cents,
        'place_created_at', pl.created_at,
        'sales_30d_cents', coalesce(s.sales_30d_cents, 0),
        'refunds_90d', coalesce(s.refunds_90d, 0),
        'disputes_90d', coalesce(s.disputes_90d, 0),
        'questionnaire', l.questionnaire)
        || jsonb_build_object(
        'decided_by_email', coalesce(du.email::text, case when l.fx_source = 'manual' then l.signed_by_email end),
        'ended_by_email', eu.email::text,
        'accepted_at', l.accepted_at,
        'accepted_by_email', l.accepted_by_email,
        'used_cents', c.used_cents, 'remaining_cents', c.remaining_cents,
        'unlined_cents', u.cents,
        'commerce_account_number', ca.number, 'commerce_account_status', ca.status)
      order by (l.status = 'pending') desc, l.signed_at desc, l.id)
      from lines l
      join facts pl on pl.id = l.place_id
      join public.commerce_accounts ca on ca.id = l.commerce_account_id
      left join sales s on s.commerce_account_id = l.commerce_account_id
      left join chain c on c.line_id = l.id
      left join unlined u on u.place_id = l.place_id
      left join auth.users du on du.id = l.decided_by
      left join auth.users eu on eu.id = l.ended_by), '[]'::jsonb));
$function$;


-- ── Closing, archiving, checking ──────────────────────────────────────────────

create or replace function public.admin_closures(p_livemode boolean)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with held as (
    select h.place_id, h.currency, sum(h.cents)::bigint as cents
      from (select e.place_id, e.currency, e.amount_cents::bigint as cents from public.wallet_entries e
             join public.commerce_accounts a on a.id = e.commerce_account_id and a.status = 'open' where e.livemode = p_livemode
            union all
            select g.place_id, g.currency, g.amount_cents from public.wallet_gifts g
             join public.commerce_accounts a on a.id = g.commerce_account_id and a.status = 'open'
             where g.livemode = p_livemode and g.status = 'open') h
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

create or replace function public.admin_place_closure_statement(p_place_id uuid, p_livemode boolean)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_place public.places%rowtype;
  v_currency text;
  v_outstanding bigint;
  v_owed bigint;
  v_guests jsonb;
  v_account uuid := internal.commerce_account_open_id(p_place_id);  -- MESITA-7123
begin
  if p_place_id is null or p_livemode is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into v_place from public.places where id = p_place_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  v_currency := lower(v_place.currency);

  v_outstanding := public.wallet_place_outstanding(p_place_id, v_currency, p_livemode);

  with held as (
    select e.consumer_id, e.amount_cents::bigint as ledger_cents, 0::bigint as gift_cents
      from public.wallet_entries e
     where e.commerce_account_id = v_account and e.currency = v_currency and e.livemode = p_livemode
    union all
    select g.sender_id, 0, g.amount_cents
      from public.wallet_gifts g
     where g.commerce_account_id = v_account and g.currency = v_currency and g.livemode = p_livemode
       and g.status = 'open'
  ), per_guest as (
    select consumer_id, sum(ledger_cents) as ledger_cents, sum(gift_cents) as gift_cents,
           sum(ledger_cents + gift_cents) as balance_cents
      from held
     group by consumer_id
  )
  select coalesce(sum(p.balance_cents), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'consumer_id', p.consumer_id,
           'first_name', c.first_name,
           'last_name', c.last_name,
           'code', c.code,
           'balance_cents', p.balance_cents,
           'ledger_cents', p.ledger_cents,
           'open_gift_cents', p.gift_cents)
           order by p.balance_cents desc, p.consumer_id) filter (where p.balance_cents <> 0), '[]'::jsonb)
    into v_owed, v_guests
    from per_guest p
    left join public.consumers c on c.id = p.consumer_id;

  return jsonb_build_object(
    'ok', true,
    'place_id', p_place_id,
    'place_name', v_place.name,
    'currency', v_currency,
    'livemode', p_livemode,
    'closed_at', v_place.closed_at,
    'closed_by', v_place.closed_by,
    'closed_note', v_place.closed_note,
    'owed_cents', v_owed,
    'in_flight_cents', v_outstanding - v_owed,
    'outstanding_cents', v_outstanding,
    'guests', v_guests);
end;
$function$;

create or replace function public.place_archive(p_place_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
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
                group by commerce_account_id, currency having sum(amount_cents) > 0)
       or exists (select 1 from public.wallet_gifts where place_id = p_place_id and livemode and status = 'open')
       or exists (select 1 from public.wallet_purchases
                   where place_id = p_place_id and livemode and status in ('opening', 'open'))
       -- MESITA-7123: every account counts here, and one terminated but not
       -- settled still owes Mesita.
       or exists (select 1 from public.commerce_accounts
                   where place_id = p_place_id and livemode and status in ('payment_due', 'in_collection', 'clearing')) then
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

create or replace function public.wallet_reconcile_run()
 returns table(run_check text, run_ok boolean, run_found integer, run_error text)
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_check text;
  v_found integer;
  v_now timestamptz := now();
begin
  foreach v_check in array array[
    'negative_balance', 'purchase_credit_sum',
    'duplicate_intent', 'refund_over_charge',
    'stripe_event_unfinished',
    'partner_debt_other_currency', 'partner_commission_held',
    'partner_take_back_stuck', 'credit_on_unpaid_purchase'
  ] loop
    begin
      with hits as (
        select 'ledger'::text as kind, md5(coalesce(e.consumer_id::text, 'deleted') || e.commerce_account_id::text || e.currency || e.livemode::text)::uuid as sid,
               jsonb_build_object('consumer_id', e.consumer_id, 'place_id', e.place_id,
                                  'commerce_account_id', e.commerce_account_id, 'currency', e.currency,
                                  'livemode', e.livemode, 'balance_cents', sum(e.amount_cents)) as detail
          from public.wallet_entries e
         where v_check = 'negative_balance'
         -- MESITA-7123: per Commerce account, so one's credit never hides another's debt.
         group by e.consumer_id, e.place_id, e.commerce_account_id, e.currency, e.livemode
        having sum(e.amount_cents) < 0
        union all
        select 'purchase', p.id, jsonb_build_object('expected_cents', p.amount_cents + coalesce(p.bonus_cents, 0),
                                                    'credited_cents', coalesce(c.credited, 0), 'status', p.status)
          from public.wallet_purchases p
          left join lateral (
            select sum(e.amount_cents) as credited from public.wallet_entries e
             where e.purchase_id = p.id and e.kind in ('prepay', 'voucher', 'bonus')
          ) c on true
         where v_check = 'purchase_credit_sum'
           and p.status in ('paid', 'partly_refunded', 'refunded', 'needs_review')
           and p.paid_at is not null
           -- MESITA-6205: a refund of a purchase that never had credit
           -- (given up, then refunded) is complete with none.
           and not (coalesce(c.credited, 0) = 0 and p.refunded_cents > 0)
           and coalesce(c.credited, 0) <> p.amount_cents + coalesce(p.bonus_cents, 0)
        union all
        select 'intent', md5(d.pi)::uuid, jsonb_build_object('payment_intent', d.pi, 'rows', d.n, 'table', d.tbl)
          from (
            select stripe_payment_intent_id as pi, count(distinct coalesce(basket_lead_id, id)) as n, 'wallet_purchases' as tbl
              from public.wallet_purchases where stripe_payment_intent_id is not null
             group by stripe_payment_intent_id
            union all
            -- MESITA-6205: the same intent on a voucher purchase and on a
            -- payment (each table keeps its own intent unique).
            select p.stripe_payment_intent_id, 2, 'wallet_purchases+wallet_payments'
              from public.wallet_purchases p
             where p.stripe_payment_intent_id is not null
               and exists (select 1 from public.wallet_payments w
                            where w.stripe_payment_intent_id = p.stripe_payment_intent_id)
             group by p.stripe_payment_intent_id
          ) d
         where v_check = 'duplicate_intent' and d.n > 1
        union all
        select 'payment', w.id, jsonb_build_object('refunded_cents', w.refunded_cents, 'charged_cents', w.card_cents + w.tip_cents)
          from public.wallet_payments w
         where v_check = 'refund_over_charge' and coalesce(w.refunded_cents, 0) > w.card_cents + w.tip_cents
        union all
        select 'stripe_event', md5('stripe_platform_events:' || s.id)::uuid,
               jsonb_build_object('table', 'stripe_platform_events', 'event_id', s.id, 'type', s.type,
                                  'received_at', s.received_at, 'last_error', s.last_error)
          from public.stripe_platform_events s
         where v_check = 'stripe_event_unfinished'
           and s.processed_at is null and s.received_at < v_now - interval '1 day'
        union all
        select 'stripe_event', md5('stripe_connect_events:' || c.id)::uuid,
               jsonb_build_object('table', 'stripe_connect_events', 'event_id', c.id, 'type', c.type,
                                  'account', c.account, 'received_at', c.received_at)
          from public.stripe_connect_events c
         where v_check = 'stripe_event_unfinished'
           and c.processed_at is null and c.received_at < v_now - interval '1 day'
        union all
        -- MESITA-5935: a debt partner_commission_net cannot recover, since
        -- the partner's later commissions are in another currency.
        select 'partner_commission', d.id,
               jsonb_build_object('partner_id', d.partner_id, 'code', d.code, 'currency', d.currency,
                                  'livemode', d.livemode, 'owed_cents', d.owed_back_cents - d.recovered_cents,
                                  'other_currencies', o.currencies)
          from public.partner_commissions d
          join lateral (
            select jsonb_agg(distinct c.currency) as currencies
              from public.partner_commissions c
             where c.partner_id = d.partner_id
               and c.livemode = d.livemode
               and c.currency <> d.currency
               and c.status in ('pending', 'transferred')
               and c.created_at > d.created_at
          ) o on o.currencies is not null
         where v_check = 'partner_debt_other_currency'
           and d.owed_back_cents > d.recovered_cents
        union all
        -- MESITA-5935: a pending commission of a partner who left the
        -- program waits for Pato, never for a transfer.
        select 'partner_commission', c.id,
               jsonb_build_object('partner_id', c.partner_id, 'code', c.code, 'currency', c.currency,
                                  'livemode', c.livemode, 'commission_cents', c.commission_cents,
                                  'partner_left_at', p.deactivated_at)
          from public.partner_commissions c
          join public.partners p on p.id = c.partner_id
         where v_check = 'partner_commission_held'
           and c.status = 'pending'
           and p.deactivated_at is not null
        union all
        -- MESITA-5952: a take-back the sweep has retried for more than a
        -- day (Stripe keeps rejecting the reversal, reversal_rejected).
        select 'partner_commission', t.id,
               jsonb_build_object('partner_id', t.partner_id, 'code', t.code, 'currency', t.currency,
                                  'livemode', t.livemode,
                                  'due_back_cents', t.taken_back_cents - t.reversed_cents - t.owed_back_cents,
                                  'transfer', t.stripe_transfer_id, 'open_since', t.take_back_open_since)
          from public.partner_commissions t
         where v_check = 'partner_take_back_stuck'
           and t.taken_back_cents > t.reversed_cents + t.owed_back_cents
           and t.status not in ('pending', 'void')
           and t.take_back_open_since < v_now - interval '24 hours'
        union all
        -- MESITA-6205: credit on the ledger of a purchase that was never paid.
        select 'purchase', p.id, jsonb_build_object('credited_cents', c.credited, 'status', p.status)
          from public.wallet_purchases p
          join lateral (
            select sum(e.amount_cents) as credited from public.wallet_entries e
             where e.purchase_id = p.id and e.kind in ('prepay', 'voucher', 'bonus') and e.amount_cents > 0
          ) c on c.credited > 0
         where v_check = 'credit_on_unpaid_purchase'
           and (p.paid_at is null or p.status in ('opening', 'open', 'failed', 'expired'))
      ), up as (
        insert into public.wallet_reconcile_findings (check_key, subject_kind, subject_id, detail, first_seen_at, last_seen_at)
        select v_check, h.kind, h.sid, h.detail, v_now, v_now from hits h
        on conflict (check_key, subject_kind, subject_id)
          do update set detail = excluded.detail, last_seen_at = excluded.last_seen_at
        returning 1
      )
      select count(*) into v_found from up;

      insert into public.wallet_reconcile_runs (check_key, ran_at, ok, found) values (v_check, v_now, true, v_found);
      run_check := v_check; run_ok := true; run_found := v_found; run_error := null;
      return next;
    exception when others then
      insert into public.wallet_reconcile_runs (check_key, ran_at, ok, found, error) values (v_check, v_now, false, 0, sqlerrm);
      run_check := v_check; run_ok := false; run_found := 0; run_error := sqlerrm;
      return next;
    end;
  end loop;
end;
$function$;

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


-- ── Opening the next account ───────────────────────────────────────────────

create or replace function public.commerce_account_open(p_place_id uuid, p_admin uuid, p_note text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_place public.places%rowtype;
  v_last public.commerce_accounts;
  v_new public.commerce_accounts;
begin
  if p_place_id is null or p_admin is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  -- The order every other door takes them in: the place's verification lock
  -- (a handover, a signature), its money lock (a sale, a close), its row.
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  select * into v_place from public.places where id = p_place_id for no key update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into v_last from public.commerce_accounts where place_id = p_place_id order by number desc limit 1;
  if not found then
    -- The first one opens by itself when the place connects Stripe.
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  if v_last.status = 'open' then
    return jsonb_build_object('ok', false, 'code', 'already_open', 'number', v_last.number);
  end if;
  if v_last.status <> 'settled' then
    return jsonb_build_object('ok', false, 'code', 'not_settled', 'number', v_last.number, 'status', v_last.status);
  end if;
  if v_place.closed_at is not null or v_place.status::text = 'archived' then
    return jsonb_build_object('ok', false, 'code', 'place_closed');
  end if;
  if v_place.business_status is distinct from 'OPERATIONAL' then
    return jsonb_build_object('ok', false, 'code', 'not_operating', 'google', v_place.business_status);
  end if;

  insert into public.commerce_accounts (place_id, number, opened_by)
  values (p_place_id, v_last.number + 1, p_admin)
  returning * into v_new;
  -- MESITA-7108's rule, reused: an account no owner stands behind does not
  -- charge, so the owner confirms Stripe again (or connects another) before
  -- the new account sells. The signature and the lines start empty by
  -- themselves: they belonged to the last account. The nil id, not null: a
  -- place with no owner has a null one, which would read as confirmed.
  update public.place_payment_accounts
     set owner_id = '00000000-0000-0000-0000-000000000000' where place_id = p_place_id;
  raise log '[commerce-account] %', jsonb_build_object('place_id', p_place_id, 'opened', v_new.number, 'by', p_admin);
  return jsonb_build_object('ok', true, 'place_id', p_place_id, 'commerce_account_id', v_new.id,
                            'number', v_new.number, 'opened_at', v_new.opened_at, 'note', v_note);
end;
$function$;
revoke all on function public.commerce_account_open(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.commerce_account_open(uuid, uuid, text) to service_role;
comment on function public.commerce_account_open(uuid, uuid, text) is
  'MESITA-7123: staff open a place''s next Commerce account (admin-commerce-account-open). Codes: bad_request, note_required, not_found, no_account, already_open, not_settled, place_closed, not_operating. It starts empty: no signature, no line, no debt, and Stripe waits for the owner to confirm it.';
