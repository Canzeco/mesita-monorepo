-- MESITA-6200 (Super Audit): the database's cron jobs are staggered, money
-- rows are bounded and named, credit-only bill holds stay out of the Stripe
-- settle batch, and plain-text secrets, dead money code and unbounded event
-- tables are gone. Additive, idempotent and safe on live data.
--
--   1. cron: five 5-minute jobs no longer fire on the same second (P3-db-integrity-32)
--   2. Instagram token: Vault holds it; expires_at stays in the table (P3-db-security-8)
--   3. plain indexes behind six foreign keys (P3-db-integrity-8)
--   4. unnamed CHECKs on four money tables say their rule (P3-db-integrity-30)
--   5. BEFORE UPDATE touch_updated_at on every table that carries updated_at (P3-db-security-20)
--   6. a daily prune for the two Stripe event replay guards (P3-db-integrity-33)
--   7. fee CHECKs on wallet_purchases and wallet_payments (P2-db-integrity-10)
--   8. wallet_confirm_outside is dropped: nothing calls it (P3-db-integrity-19)
--   9. wallet_settle_batch leaves a bill's credit-only hold to the bill (P2-be-money-10)
--
-- Decisions: the payment proof token and the calendar feed tokens keep their
-- plain-text columns (see the MESITA-6200 comments): the guest reopens the
-- same receipt QR, and a calendar's link, from the stored token. Everything
-- else on the issue is here.

-- ── 1. Staggered cron ───────────────────────────────────────────────────────
-- Five minutes hold five distinct minute offsets. HTTP jobs get their own
-- minute; the two plain-SQL jobs (cheap) share the last one. Each job is
-- altered only if it exists, by name, so a replay or a project without a
-- job does nothing.
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('sync-premier',                       '0-59/5 * * * *'),
      ('settle-wallet',                      '1-59/5 * * * *'),
      ('sync-place-creates',                 '2-59/5 * * * *'),
      ('sync-partner-transfers',             '3-59/5 * * * *'),
      ('recompute-premier',                  '4-59/5 * * * *'),
      ('close-stale-place-enrichment-runs',  '4-59/5 * * * *')
    ) as t (jobname, schedule)
  loop
    if exists (select 1 from cron.job j where j.jobname = r.jobname) then
      perform cron.alter_job((select j.jobid from cron.job j where j.jobname = r.jobname), schedule := r.schedule);
    end if;
  end loop;
end $$;

-- ── 2. The Instagram bot's token lives in Vault ─────────────────────────────
-- The table keeps expires_at and refreshed_at; the token is a Vault secret.
-- This migration COPIES (supabase/CLAUDE.md#contract-drops): the functions
-- live in the minutes before the deploy still read the column. The new
-- reader empties the column the first time it runs, and an old refresh
-- written in that window is moved into Vault by that same read.
alter table public.meta_instagram_token alter column access_token drop not null;

create or replace function public.service_instagram_token()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
  v_plain text;
begin
  select s.decrypted_secret into v_token
    from vault.decrypted_secrets s where s.name = 'meta_instagram_access_token';
  select nullif(btrim(t.access_token), '') into v_plain
    from public.meta_instagram_token t where t.id;
  -- Vault wins; plain text only fills an empty Vault (a refresh an older
  -- function wrote in the deploy window), and never stays.
  if v_token is null and v_plain is not null then
    perform public.service_instagram_token_set(v_plain, (select t.expires_at from public.meta_instagram_token t where t.id));
    v_token := v_plain;
  end if;
  if v_plain is not null then
    update public.meta_instagram_token set access_token = null where id and access_token is not null;
  end if;
  return v_token;
end;
$$;

create or replace function public.service_instagram_token_set(p_token text, p_expires_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_token text := btrim(coalesce(p_token, ''));
begin
  if v_token = '' then
    raise exception 'service_instagram_token_set: empty token' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(pg_catalog.hashtext('service_instagram_token_set'));
  select s.id into v_id from vault.secrets s where s.name = 'meta_instagram_access_token';
  if v_id is null then
    perform vault.create_secret(v_token, 'meta_instagram_access_token', 'Instagram DM bot Meta user token (MESITA-6200)');
  else
    perform vault.update_secret(v_id, v_token, 'meta_instagram_access_token', 'Instagram DM bot Meta user token (MESITA-6200)');
  end if;
  insert into public.meta_instagram_token (id, access_token, expires_at, refreshed_at)
  values (true, null, p_expires_at, now())
  on conflict (id) do update
    set access_token = null, expires_at = excluded.expires_at, refreshed_at = excluded.refreshed_at;
end;
$$;

revoke all on function public.service_instagram_token() from public, anon, authenticated;
revoke all on function public.service_instagram_token_set(text, timestamptz) from public, anon, authenticated;
grant execute on function public.service_instagram_token() to service_role;
grant execute on function public.service_instagram_token_set(text, timestamptz) to service_role;

comment on function public.service_instagram_token() is
  'MESITA-6200: the Instagram DM bot''s Meta token, read from Vault (null when none: the caller falls back to its secret). Empties the plain-text column. Service role only.';
comment on function public.service_instagram_token_set(text, timestamptz) is
  'MESITA-6200: stores the refreshed Instagram token in Vault and its expiry in meta_instagram_token. Service role only.';
comment on column public.meta_instagram_token.access_token is
  'MESITA-6200: always null once the token lives in Vault (service_instagram_token); dropped in a later migration.';

-- Copy what the table holds today into Vault. The column is emptied by the
-- first service_instagram_token() read of the new function (see above): the
-- function live in the deploy window still reads it.
do $$
declare
  v_plain text;
begin
  select nullif(btrim(t.access_token), '') into v_plain
    from public.meta_instagram_token t where t.id;
  if v_plain is not null and not exists (select 1 from vault.secrets s where s.name = 'meta_instagram_access_token') then
    perform vault.create_secret(v_plain, 'meta_instagram_access_token', 'Instagram DM bot Meta user token (MESITA-6200)');
  end if;
end $$;

-- ── 3. Plain indexes behind foreign keys the partial ones do not cover ──────
create index if not exists place_members_place_id_idx on public.place_members (place_id);
create index if not exists place_members_consumer_id_idx on public.place_members (consumer_id);
create index if not exists place_invites_place_id_idx on public.place_invites (place_id);
create index if not exists consumer_suspensions_consumer_id_idx on public.consumer_suspensions (consumer_id);
create index if not exists wallet_gifts_place_id_idx on public.wallet_gifts (place_id);
create index if not exists wallet_entries_bill_id_idx on public.wallet_entries (bill_id);

-- ── 4. Named CHECKs on the money tables ─────────────────────────────────────
-- ALTER ... RENAME CONSTRAINT keeps the rule; only the error message changes.
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('loyalty_cards_contracts',   'loyalty_cards_contracts_check',   'loyalty_cards_contracts_ended_after_signed_chk'),
      ('loyalty_cards_contracts',   'loyalty_cards_contracts_check1',  'loyalty_cards_contracts_end_reason_pairs_ended_chk'),
      ('place_creation_payments',   'place_creation_payments_check',   'place_creation_payments_created_has_place_chk'),
      ('place_creation_payments',   'place_creation_payments_check1',  'place_creation_payments_refund_has_reason_chk'),
      ('place_creation_payments',   'place_creation_payments_check2',  'place_creation_payments_refunded_has_time_chk'),
      ('place_credit_lines',        'place_credit_lines_check',        'place_credit_lines_fx_shape_chk'),
      ('place_credit_lines',        'place_credit_lines_check1',       'place_credit_lines_identity_fx_chk'),
      ('place_credit_lines',        'place_credit_lines_check2',       'place_credit_lines_fee_bps_order_chk'),
      ('place_credit_lines',        'place_credit_lines_check3',       'place_credit_lines_pending_is_undecided_chk'),
      ('place_credit_lines',        'place_credit_lines_check4',       'place_credit_lines_ended_only_approved_chk'),
      ('place_credit_lines',        'place_credit_lines_check5',       'place_credit_lines_end_note_pairs_ended_chk'),
      ('premier_refill_purchases',  'premier_refill_purchases_check',  'premier_refill_purchases_paid_at_chk'),
      ('premier_refill_purchases',  'premier_refill_purchases_check1', 'premier_refill_purchases_granted_has_end_chk'),
      ('premier_refill_purchases',  'premier_refill_purchases_check2', 'premier_refill_purchases_refusal_code_chk')
    ) as t (tbl, old_name, new_name)
  loop
    if exists (select 1 from pg_constraint c
                where c.conrelid = ('public.' || r.tbl)::regclass and c.conname = r.old_name and c.contype = 'c')
       and not exists (select 1 from pg_constraint c
                        where c.conrelid = ('public.' || r.tbl)::regclass and c.conname = r.new_name) then
      execute format('alter table public.%I rename constraint %I to %I', r.tbl, r.old_name, r.new_name);
    end if;
  end loop;
end $$;

-- ── 5. updated_at is kept by the database ───────────────────────────────────
-- Every table in public that carries updated_at and has no trigger that
-- maintains it gets internal.touch_updated_at(): now(), never earlier than the
-- row's own, unless the statement set updated_at itself (pay_bills keeps
-- the clock a function passes in, and a test runs ahead of now()).
-- Found at run time, so the list never goes stale; a table that has one
-- already is left alone.
create or replace function internal.touch_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if new.updated_at is not distinct from old.updated_at then
    new.updated_at := greatest(now(), old.updated_at);
  end if;
  return new;
end;
$$;
revoke all on function internal.touch_updated_at() from public, anon, authenticated;

do $$
declare
  r record;
begin
  for r in
    select c.oid, c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attname = 'updated_at' and not a.attisdropped
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and not c.relispartition
       and not exists (
         select 1 from pg_trigger g
          where g.tgrelid = c.oid and not g.tgisinternal and g.tgfoid::regproc::text ilike '%updated_at%')
  loop
    execute format('drop trigger if exists %I on public.%I', r.relname || '_set_updated_at', r.relname);
    execute format(
      'create trigger %I before update on public.%I for each row execute function internal.touch_updated_at()',
      r.relname || '_set_updated_at', r.relname);
  end loop;
end $$;

-- ── 6. The Stripe event replay guards are pruned ────────────────────────────
-- Stripe stops retrying an event after three days; thirty is a wide margin.
-- A row whose work never committed (processed_at null) stays: it is a finding.
select cron.unschedule('prune-stripe-connect-events')
where exists (select 1 from cron.job where jobname = 'prune-stripe-connect-events');
select cron.schedule(
  'prune-stripe-connect-events',
  '25 4 * * *',
  $cron$ delete from public.stripe_connect_events
          where processed_at is not null
            and processed_at < now() - interval '30 days'; $cron$
);
select cron.unschedule('prune-stripe-platform-events')
where exists (select 1 from cron.job where jobname = 'prune-stripe-platform-events');
select cron.schedule(
  'prune-stripe-platform-events',
  '27 4 * * *',
  $cron$ delete from public.stripe_platform_events
          where processed_at is not null
            and processed_at < now() - interval '30 days'; $cron$
);

-- ── 7. Fee bounds ───────────────────────────────────────────────────────────
-- A fee never exceeds the amount, and the part of it that followed a refund
-- never exceeds the fee. Every writer already caps fee_refunded_cents at
-- application_fee_cents; the row now refuses what a writer gets wrong.
-- Added NOT VALID, then validated: the live rows were read first (none break).
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('wallet_purchases', 'wallet_purchases_fee_refunded_within_fee_chk', 'fee_refunded_cents <= application_fee_cents'),
      ('wallet_purchases', 'wallet_purchases_fee_within_amount_chk',       'application_fee_cents <= amount_cents'),
      ('wallet_payments',  'wallet_payments_fee_refunded_within_fee_chk',  'fee_refunded_cents <= application_fee_cents'),
      ('wallet_payments',  'wallet_payments_fee_within_amount_chk',        'application_fee_cents <= amount_cents')
    ) as t (tbl, cname, rule)
  loop
    if not exists (select 1 from pg_constraint c
                    where c.conrelid = ('public.' || r.tbl)::regclass and c.conname = r.cname) then
      execute format('alter table public.%I add constraint %I check (%s) not valid', r.tbl, r.cname, r.rule);
    end if;
    execute format('alter table public.%I validate constraint %I', r.tbl, r.cname);
  end loop;
end $$;

-- ── 8. The unused money function goes ───────────────────────────────────────
-- No function, cron job or Edge Function calls it: the waiter's Received is
-- pay_bill_receive. Its pgTAP callers go in the same PR.
-- contract-drop-ok: unused no function, cron job or Edge Function calls it (checked live, 2026-12-06)
drop function if exists public.wallet_confirm_outside(uuid, timestamptz);

-- ── 9. The settle batch never sees a bill's credit-only hold ────────────────
-- A hold taken for a bill (wallet_payments.bill_id) with no card part has no
-- Checkout session: the cron read it as no_session and released the guest's
-- credit while the bill was still open. The bill's own timer (pay_bill_end)
-- owns those rows. Same body as MESITA-3544, plus `bill_id is null`.
create or replace function public.wallet_settle_batch(p_limit integer)
 returns table (
   kind text, id uuid, consumer_id uuid, place_id uuid, stripe_checkout_session_id text,
   stripe_account_id text, created_at timestamptz, expires_at timestamptz, settle_tries integer,
   status text, voucher text, livemode boolean)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  return query
  with p as (
    select wp.id from public.wallet_purchases wp
     where wp.status in ('opening', 'open')
     order by wp.created_at
     limit greatest(p_limit, 0)
     for update skip locked
  ), pu as (
    update public.wallet_purchases wp
       set settle_tries = wp.settle_tries + 1, updated_at = now()
      from p where wp.id = p.id
    returning 'purchase'::text as kind, wp.id, wp.consumer_id, wp.place_id, wp.stripe_checkout_session_id,
              wp.stripe_account_id, wp.created_at, null::timestamptz as expires_at, wp.settle_tries,
              wp.status, wp.voucher, wp.livemode
  ), y as (
    select wy.id from public.wallet_payments wy
     where wy.status in ('opening', 'open') and wy.outside_cents = 0 and wy.bill_id is null
     order by wy.created_at
     limit greatest(p_limit, 0)
     for update skip locked
  ), yu as (
    update public.wallet_payments wy
       set settle_tries = wy.settle_tries + 1, updated_at = now()
      from y where wy.id = y.id
    returning 'payment'::text as kind, wy.id, wy.consumer_id, wy.place_id, wy.stripe_checkout_session_id,
              wy.stripe_account_id, wy.created_at, wy.expires_at, wy.settle_tries,
              wy.status, null::text as voucher, wy.livemode
  )
  select * from pu
  union all
  select * from yu
  order by created_at;
end;
$function$;

revoke all on function public.wallet_settle_batch(integer) from public, anon, authenticated;
grant execute on function public.wallet_settle_batch(integer) to service_role;

comment on function public.wallet_settle_batch(integer) is
  'MESITA-3305 Wallet: the cron''s batch: up to p_limit open purchases and p_limit open payments with no outside part (MESITA-3544) and no bill (MESITA-6200: a bill''s hold ends with the bill), oldest first, for update skip locked, settle_tries bumped. Service role only.';
