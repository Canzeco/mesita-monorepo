-- MESITA-7108 — Commerce: a new owner confirms Stripe and signs the Credit
-- Account before card sales resume, and old Stripe accounts are kept.
--
-- Until now a handover only swapped the seats: card money kept going to the
-- old owner's Stripe account, and the old owner's signature stood for the new
-- one. Now the Stripe account and the signature each name the owner they are
-- for (owner_id) and count only while that owner holds the seat:
--
--   place_payment_accounts   stripe_charges_enabled is what Stripe last said;
--                            charges_enabled, the column every door that
--                            charges a card reads, is that AND owner_confirmed.
--                            So vouchers, bids and card bills pause and resume
--                            together, with no door changed. Cash bills never
--                            read it.
--   loyalty_cards_contracts  owner_current. While false, wallet_open_purchase
--                            (vouchers and bids) opens nothing.
--
-- One trigger on place_members keeps both flags, so every way a place changes
-- hands counts: a transfer, a staff decision, an owner who leaves, a deleted
-- account. The place's switches are never touched: sales resume by themselves.
--
--   place_payment_accounts_other   the place's other Stripe accounts: at most
--                            one `pending` (being set up, the current one keeps
--                            selling) and any number `archived`. The Connect
--                            receiver reads it, so a dispute or a refund on an
--                            old account still reaches the ledger.
--
-- Additive: no column, function or row is removed. The one live account and
-- every live signature are stamped with today's owner, so nothing pauses here.
--
-- Rollback: drop the triggers and functions below, set charges_enabled =
--           stripe_charges_enabled, drop the new columns and the new table,
--           and re-create wallet_open_purchase (20270126093400),
--           loyalty_cards_contract_resign and place_credit_room_batch
--           (20270128200500) as they were.

create or replace function internal.place_owner(p_place_id uuid)
 returns uuid
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select m.consumer_id from public.place_members m
   where m.place_id = p_place_id and m.role = 'owner' and m.revoked_at is null;
$function$;
revoke all on function internal.place_owner(uuid) from public, anon, authenticated;
comment on function internal.place_owner(uuid) is
  'MESITA-7108: the place''s owner now (one unrevoked owner seat, place_members_one_owner), or null.';

-- ── The Stripe account ─────────────────────────────────────────────────────

alter table public.place_payment_accounts
  add column if not exists owner_id uuid,
  add column if not exists connected_by uuid,
  add column if not exists owner_confirmed boolean not null default true,
  add column if not exists stripe_charges_enabled boolean not null default false;
comment on column public.place_payment_accounts.owner_id is
  'MESITA-7108: the owner who connected or confirmed this account, a plain uuid on purpose. Null: the place had no owner then.';
comment on column public.place_payment_accounts.connected_by is
  'MESITA-7108: the user who connected or last confirmed this account (the owner, or Mesita staff for them).';
comment on column public.place_payment_accounts.owner_confirmed is
  'MESITA-7108: owner_id is the place''s owner now. Kept by triggers; a value written here is ignored.';
comment on column public.place_payment_accounts.stripe_charges_enabled is
  'MESITA-7108: charges_enabled as Stripe last reported it. Kept by a trigger from every write of charges_enabled.';
comment on column public.place_payment_accounts.charges_enabled is
  'MESITA-7108: the place can charge a card: Stripe says so AND the current owner confirmed the account. Write what Stripe says; the trigger applies the owner''s half.';

update public.place_payment_accounts
   set owner_id = internal.place_owner(place_id), stripe_charges_enabled = charges_enabled;

-- Fires before the rule below (trigger names run in order): only a write that
-- names charges_enabled is Stripe's word.
create or replace function internal.place_payment_accounts_charges_reported()
 returns trigger
 language plpgsql
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  new.stripe_charges_enabled := new.charges_enabled;
  return new;
end;
$function$;
revoke all on function internal.place_payment_accounts_charges_reported() from public, anon, authenticated;

create or replace function internal.place_payment_accounts_owner_rule()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_owner uuid := internal.place_owner(new.place_id);
begin
  if tg_op = 'INSERT' and new.owner_id is null then
    new.owner_id := v_owner;
  end if;
  new.owner_confirmed := new.owner_id is not distinct from v_owner;
  new.charges_enabled := new.stripe_charges_enabled and new.owner_confirmed;
  return new;
end;
$function$;
revoke all on function internal.place_payment_accounts_owner_rule() from public, anon, authenticated;

drop trigger if exists place_payment_accounts_charges_reported on public.place_payment_accounts;
create trigger place_payment_accounts_charges_reported
  before insert or update of charges_enabled on public.place_payment_accounts
  for each row execute function internal.place_payment_accounts_charges_reported();
drop trigger if exists place_payment_accounts_owner_rule on public.place_payment_accounts;
create trigger place_payment_accounts_owner_rule
  before insert or update on public.place_payment_accounts
  for each row execute function internal.place_payment_accounts_owner_rule();

-- ── The place's other Stripe accounts ──────────────────────────────────────

create table if not exists public.place_payment_accounts_other (
  stripe_account_id text primary key check (stripe_account_id ~ '^acct_'),
  place_id uuid not null references public.places (id) on delete cascade,
  livemode boolean not null,
  status text not null check (status in ('pending', 'archived')),
  owner_id uuid,
  connected_by uuid,
  account_country text,
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid,
  archive_reason text check (archive_reason in ('replaced', 'other_mode', 'not_finished')),
  check ((status = 'archived') = (archived_at is not null)),
  check ((status = 'archived') = (archive_reason is not null))
);
create unique index if not exists place_payment_accounts_other_one_pending
  on public.place_payment_accounts_other (place_id) where status = 'pending';
create index if not exists place_payment_accounts_other_place_idx
  on public.place_payment_accounts_other (place_id);
alter table public.place_payment_accounts_other enable row level security;
revoke all on table public.place_payment_accounts_other from public, anon, authenticated;
grant all on table public.place_payment_accounts_other to service_role;
comment on table public.place_payment_accounts_other is
  'MESITA-7108: a place''s Stripe accounts besides the current one (place_payment_accounts): at most one pending (being set up) and the archived ones, with who replaced them, when and why. New charges never use them; the Connect receiver still settles their events. EF-only.';

-- Whoever writes another account over the current one, the old one is kept.
create or replace function internal.place_payment_accounts_archive()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  insert into public.place_payment_accounts_other
    (stripe_account_id, place_id, livemode, status, owner_id, connected_by, account_country, created_at,
     archived_at, archived_by, archive_reason)
  values (old.stripe_account_id, old.place_id, old.livemode, 'archived', old.owner_id, old.connected_by,
          old.account_country, old.created_at, now(), new.connected_by,
          case when old.livemode is distinct from new.livemode then 'other_mode' else 'replaced' end)
  -- One that comes back and is replaced again (a Stripe mode flipped twice).
  on conflict (stripe_account_id) do update
    set status = 'archived', owner_id = excluded.owner_id, connected_by = excluded.connected_by,
        archived_at = excluded.archived_at, archived_by = excluded.archived_by, archive_reason = excluded.archive_reason;
  return null;
end;
$function$;
revoke all on function internal.place_payment_accounts_archive() from public, anon, authenticated;
drop trigger if exists place_payment_accounts_archive on public.place_payment_accounts;
create trigger place_payment_accounts_archive
  after update on public.place_payment_accounts
  for each row when (old.stripe_account_id is distinct from new.stripe_account_id)
  execute function internal.place_payment_accounts_archive();

-- The new owner keeps the connected account. The seat functions take the same
-- lock, so a handover in flight is seen.
create or replace function public.place_payment_account_confirm(p_place_id uuid, p_by uuid, p_staff boolean)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_owner uuid;
begin
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  v_owner := internal.place_owner(p_place_id);
  if not coalesce(p_staff, false) and v_owner is distinct from p_by then
    return jsonb_build_object('ok', false, 'code', 'owner_only');
  end if;
  update public.place_payment_accounts
     set owner_id = v_owner, connected_by = p_by
   where place_id = p_place_id and not owner_confirmed;
  if not found and not exists (select 1 from public.place_payment_accounts where place_id = p_place_id) then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  return jsonb_build_object('ok', true);
end;
$function$;
revoke all on function public.place_payment_account_confirm(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.place_payment_account_confirm(uuid, uuid, boolean) to service_role;
comment on function public.place_payment_account_confirm(uuid, uuid, boolean) is
  'MESITA-7108: the current owner (or Mesita staff for them) keeps the connected Stripe account; card sales resume if Stripe still charges. Service role only.';

-- The pending account becomes the current one, once it can take cards. Only
-- while the owner who started it still holds the seat.
create or replace function public.place_payment_account_promote(p_stripe_account_id text, p_snapshot jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_place uuid;
  v public.place_payment_accounts_other;
begin
  select place_id into v_place from public.place_payment_accounts_other where stripe_account_id = p_stripe_account_id;
  if v_place is null then
    return jsonb_build_object('ok', false, 'code', 'not_pending');
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || v_place::text));
  select * into v from public.place_payment_accounts_other
   where stripe_account_id = p_stripe_account_id and status = 'pending' for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_pending');
  end if;
  if v.owner_id is distinct from internal.place_owner(v_place) then
    return jsonb_build_object('ok', false, 'code', 'owner_changed');
  end if;
  if not coalesce((p_snapshot ->> 'charges_enabled')::boolean, false) then
    return jsonb_build_object('ok', false, 'code', 'not_ready');
  end if;
  delete from public.place_payment_accounts_other where stripe_account_id = p_stripe_account_id;
  update public.place_payment_accounts
     set stripe_account_id = v.stripe_account_id,
         livemode = v.livemode,
         owner_id = v.owner_id,
         connected_by = v.connected_by,
         account_country = coalesce(p_snapshot ->> 'account_country', v.account_country),
         charges_enabled = true,
         details_submitted = coalesce((p_snapshot ->> 'details_submitted')::boolean, false),
         payouts_enabled = coalesce((p_snapshot ->> 'payouts_enabled')::boolean, false),
         requirements_due = coalesce(p_snapshot -> 'requirements_due', '[]'::jsonb),
         disabled_reason = p_snapshot ->> 'disabled_reason',
         last_event_created = null,
         apple_pay_domain_at = null,
         google_pay_domain_at = null,
         pm_domains_checked_at = null,
         created_at = v.created_at
   where place_id = v_place;
  if not found then
    raise exception 'place_payment_account_promote: place % has no current account', v_place;
  end if;
  return jsonb_build_object('ok', true, 'place_id', v_place);
end;
$function$;
revoke all on function public.place_payment_account_promote(text, jsonb) from public, anon, authenticated;
grant execute on function public.place_payment_account_promote(text, jsonb) to service_role;
comment on function public.place_payment_account_promote(text, jsonb) is
  'MESITA-7108: a pending Stripe account that can take cards becomes the place''s current one, in one transaction; the old one is archived. p_snapshot is snapshotFromStripe''s. Service role only.';

-- ── The Credit Account signature ───────────────────────────────────────────

alter table public.loyalty_cards_contracts
  add column if not exists owner_id uuid,
  add column if not exists owner_current boolean not null default true;
comment on column public.loyalty_cards_contracts.owner_id is
  'MESITA-7108: the place''s owner when this was signed (the signer, or the owner Mesita staff signed for), a plain uuid on purpose: the record outlives the account. Null: the place had no owner, or it ended before this column.';
comment on column public.loyalty_cards_contracts.owner_current is
  'MESITA-7108: on a live signature, owner_id is the place''s owner now. Kept by triggers; a value written here is ignored.';

update public.loyalty_cards_contracts set owner_id = internal.place_owner(place_id) where ended_at is null;

create or replace function internal.loyalty_cards_contracts_append_only()
 returns trigger
 language plpgsql
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if old.ended_at is not null
     or (new.id, new.place_id, new.signed_by, new.signed_by_email, new.signer_role, new.terms_version,
         new.text_sha256, new.signed_at, new.ip, new.user_agent, new.created_at, new.owner_id)
        is distinct from
        (old.id, old.place_id, old.signed_by, old.signed_by_email, old.signer_role, old.terms_version,
         old.text_sha256, old.signed_at, old.ip, old.user_agent, old.created_at, old.owner_id) then
    raise exception 'loyalty_cards_contracts is append-only: only ending a live agreement is allowed'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

-- A signature is for the owner of this moment. The seat functions' lock: a
-- handover that lands first refuses the old owner's signature.
create or replace function internal.loyalty_cards_contracts_owner()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  perform pg_advisory_xact_lock(hashtext('place_verification:' || new.place_id::text));
  new.owner_id := internal.place_owner(new.place_id);
  new.owner_current := true;
  if new.signer_role = 'owner' and new.owner_id is not null and new.owner_id is distinct from new.signed_by then
    raise exception 'not_the_owner: only the place''s current owner signs its Credit Account'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;
revoke all on function internal.loyalty_cards_contracts_owner() from public, anon, authenticated;
drop trigger if exists loyalty_cards_contracts_owner on public.loyalty_cards_contracts;
create trigger loyalty_cards_contracts_owner
  before insert on public.loyalty_cards_contracts
  for each row execute function internal.loyalty_cards_contracts_owner();

create or replace function public.loyalty_cards_contract_resign(
  p_place_id uuid, p_currency text, p_signed_by uuid, p_signed_by_email text, p_signer_role text,
  p_terms_version text, p_text_sha256 text, p_ip text, p_user_agent text)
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
   where place_id = p_place_id and ended_at is null and (terms_version <> p_terms_version or not owner_current);
  insert into public.loyalty_cards_contracts (place_id, currency, signed_by, signed_by_email, signer_role,
                                              terms_version, text_sha256, ip, user_agent)
  values (p_place_id, p_currency, p_signed_by, p_signed_by_email, p_signer_role,
          p_terms_version, p_text_sha256, p_ip, p_user_agent)
  returning id into v_id;
  perform set_config('mesita.contract_resign', 'off', true);
  return v_id;
end;
$function$;

-- ── The owner's seat ───────────────────────────────────────────────────────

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
   where c.place_id = any (v_places) and c.ended_at is null
     and c.owner_current is distinct from (c.owner_id is not distinct from internal.place_owner(c.place_id));
  return null;
end;
$function$;
revoke all on function internal.place_members_owner_changed() from public, anon, authenticated;
drop trigger if exists place_members_owner_changed on public.place_members;
create trigger place_members_owner_changed
  after insert or delete or update of role, revoked_at, consumer_id, place_id on public.place_members
  for each row execute function internal.place_members_owner_changed();

-- ── The doors that sell credit ─────────────────────────────────────────────

-- Byte for byte 20270126093400's, plus the MESITA-7108 check.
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
     and l.place_id = v_place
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
              where c.place_id = v_place and c.ended_at is null and not c.owner_current) then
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

-- A place whose new owner has not signed has no room, as its buy door says.
create or replace function public.place_credit_room_batch(p_place_ids uuid[], p_livemode boolean)
 returns table (place_id uuid, currency text, outstanding_cents bigint, limit_cents bigint)
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select p.id,
         lower(p.currency),
         public.wallet_place_outstanding(p.id, lower(p.currency), p_livemode)::bigint,
         case when exists (select 1 from public.loyalty_cards_contracts c
                            where c.place_id = p.id and c.ended_at is null and not c.owner_current)
              then 0::bigint
              else (public.place_credit_limit_info(p.id, p_livemode) ->> 'limit_cents')::bigint
         end
    from public.places p
   where p.id = any(coalesce(p_place_ids, '{}'::uuid[]));
$function$;

-- The Admin reset as 20270129113100 left it, naming every Stripe account it
-- strands, the pending and the archived ones too.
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

-- Post-flight: nothing that charged before this migration stopped charging.
do $$
begin
  if exists (select 1 from public.place_payment_accounts where stripe_charges_enabled and not charges_enabled) then
    raise exception 'MESITA-7108: an account that charged was paused by the backfill';
  end if;
  if exists (select 1 from public.loyalty_cards_contracts where ended_at is null and not owner_current) then
    raise exception 'MESITA-7108: a live signature lost its owner in the backfill';
  end if;
end $$;
