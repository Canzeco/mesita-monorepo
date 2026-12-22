-- MESITA-7718 (A2) — Special vouchers: advances, the Special sale, the
-- give-back and Mesita's share. Server only, and everything off.
--
-- Special = Mesita buys a place's future sales. The place is always the
-- seller. Special credit is created at the sale, never held by Mesita. An
-- ADVANCE records what Mesita paid a place and how much credit that bought
-- the right to sell (special_advances). A guest buys a Special voucher
-- (special_small, special_big) at Small's or Big's price with the Special
-- bonus; the credit comes out of the oldest advance that still has room for
-- the whole voucher; the place keeps its share of the price (10%) and the
-- rest is Mesita's share, stored in application_fee_cents.
--
-- Nothing here sends or moves money. Two switches keep it off:
--   · feature flag special_vouchers (absent = off; the Edge Functions read it);
--   · money_config.collect_special_share (absent = off). wallet_open_purchase
--     refuses a Special key while it is off (special_off).
--
-- What does NOT change: with no live special line and no Special purchase,
-- every number every reader answers is the one it answered before. A
-- standard sale is checked against the standard limit exactly as it was.
--
-- Functions redefined whole (each from its newest text, every later patch
-- kept):
--   wallet_open_purchase           from 20270207170000 (A1 left it untouched).
--                                  + the Special branch and the summed check.
--   internal.wallet_entry_link_lines   from 20270211180100 (A1). + kind by purchase.
--   wallet_credit_purchase         from 20270126102500 (no later patch). + the
--                                  late-paid re-draw and share_owed_cents.
-- Functions patched in place (pg_get_functiondef + replace, so nothing that
-- landed since their last full text is undone):
--   place_credit_room_batch        outstanding → place_standard_outstanding.
--   wallet_bid_place_room          outstanding → place_standard_outstanding.
--   wallet_refund_purchase         + the give-back and the share owed back.
--   wallet_take_back_gift          + the same, for the reversal a gift pays.
--   commerce_account_terminate     + its advances close first.
--
-- Rollback: drop the new functions, triggers, tables and columns below;
-- re-run wallet_open_purchase from 20270207170000_welcome_voucher_drop.sql,
-- internal.wallet_entry_link_lines from 20270211180100_capacity_line_kind.sql,
-- wallet_credit_purchase from
-- 20270126102500_refund_credit_cron_reconcile_fixes.sql; reverse the six
-- in-place patches (each is one replace); re-add wallet_purchases_voucher_check
-- from 20270207170000_welcome_voucher_drop.sql; drop app_config.special_config.

-- ── 1. The configuration ───────────────────────────────────────────────────

create or replace function internal.special_config_valid(p_config jsonb)
 returns boolean
 language sql
 immutable
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_typeof(p_config) = 'object', false)
     and not exists (
       select 1
         from unnest(array['bonus_bps', 'place_share_bps']) k
        where p_config ? k
          and not coalesce(case when jsonb_typeof(p_config -> k) = 'number' and (p_config ->> k) ~ '^[0-9]{1,5}$'
                                then (p_config ->> k)::integer <= 10000 end, false));
$function$;
revoke all on function internal.special_config_valid(jsonb) from public, anon, authenticated;
-- A CHECK runs its function as the role that writes the row: Edge Functions
-- write app_config as service_role, so it must be able to run this one.
grant execute on function internal.special_config_valid(jsonb) to service_role;
comment on function internal.special_config_valid(jsonb) is
  'MESITA-7718: the shape app_config.special_config must keep: an object whose bonus_bps and place_share_bps, when present, are whole numbers from 0 to 10000 (JSON numbers, never quoted: money.ts reads only those).';

alter table public.app_config
  add column if not exists special_config jsonb not null default '{"bonus_bps": 3333, "place_share_bps": 1000}'::jsonb;
alter table public.app_config
  add constraint app_config_special_config_check check (internal.special_config_valid(special_config));

comment on column public.app_config.special_config is
  'MESITA-7718: the terms of a Special voucher, one value for test and live. bonus_bps (3333): the bonus on the price, floored to the cent. place_share_bps (1000): the part of the price the place keeps; the rest is Mesita''s share. A missing key reads as its default. Changed by a SQL statement only (docs/vouchers); a change never reprices a purchase already open: the row stores its own bonus and share.';

create or replace function internal.special_config_bps(p_key text)
 returns integer
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select coalesce(
    (select case when jsonb_typeof(c.special_config -> p_key) = 'number' and (c.special_config ->> p_key) ~ '^[0-9]{1,5}$'
                 then (c.special_config ->> p_key)::integer end
       from public.app_config c
      where c.id = 1),
    case p_key when 'bonus_bps' then 3333 when 'place_share_bps' then 1000 end);
$function$;
revoke all on function internal.special_config_bps(text) from public, anon, authenticated;
comment on function internal.special_config_bps(text) is
  'MESITA-7718: one number of app_config.special_config (bonus_bps or place_share_bps), or its default (3333, 1000) when the key is missing.';

create or replace function internal.collect_special_share()
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select coalesce((select (c.money_config -> 'collect_special_share') = 'true'::jsonb
                     from public.app_config c
                    where c.id = 1), false);
$function$;
revoke all on function internal.collect_special_share() from public, anon, authenticated;
comment on function internal.collect_special_share() is
  'MESITA-7718: money_config.collect_special_share, on only when exactly true (absent = off). While it is off no Special voucher is sold: wallet_open_purchase answers special_off.';

-- ── 2. One test for "is this Special" ──────────────────────────────────────

create or replace function internal.voucher_is_special(p_voucher text)
 returns boolean
 language sql
 immutable
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select coalesce(p_voucher in ('special_small', 'special_big'), false);
$function$;
revoke all on function internal.voucher_is_special(text) from public, anon, authenticated;
-- It stands in a CHECK of wallet_purchases (below), and a CHECK runs its
-- function as the role that writes the row: service_role must be able to.
grant execute on function internal.voucher_is_special(text) to service_role;
comment on function internal.voucher_is_special(text) is
  'MESITA-7718: whether a voucher key is a Special voucher. The one place SQL compares these key strings; the TypeScript twin is voucherKindOf. Null and every other key answer false.';

create or replace function internal.special_voucher_credit(p_voucher text, p_currency text)
 returns bigint
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select (b.price + floor(b.price::numeric * internal.special_config_bps('bonus_bps') / 10000))::bigint
    from (select (c.voucher_prices_cents -> lower(p_currency)
                    ->> case p_voucher when 'special_small' then 'voucher_200' when 'special_big' then 'voucher_5000' end)::bigint as price
            from public.cashback_defaults c
           limit 1) b;
$function$;
revoke all on function internal.special_voucher_credit(text, text) from public, anon, authenticated;
comment on function internal.special_voucher_credit(text, text) is
  'MESITA-7718: the credit one Special voucher gives at today''s price and bonus, in hundredths of p_currency: special_small sells at Small''s price (voucher_200), special_big at Big''s (voucher_5000), plus the bonus floored to the cent. Null for another key or a currency with no prices.';

-- ── 3. The advances ────────────────────────────────────────────────────────

create table public.special_advances (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id) on delete cascade,
  commerce_account_id uuid not null references public.commerce_accounts (id) on delete restrict,
  livemode boolean not null,
  paid_cents bigint not null,
  face_cents bigint not null,
  sold_cents bigint not null default 0,
  currency text not null,
  paid_reference text not null,
  status text not null default 'selling',
  closed_reason text,
  closed_at timestamptz,
  closed_by uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint special_advances_amounts_check check (paid_cents > 0 and face_cents >= paid_cents),
  constraint special_advances_sold_check check (sold_cents >= 0),
  constraint special_advances_currency_check check (currency ~ '^[a-z]{3}$'),
  constraint special_advances_reference_check check (paid_reference = btrim(paid_reference) and char_length(paid_reference) between 1 and 200),
  constraint special_advances_status_check check (status in ('selling', 'sold_out', 'paused', 'closed')),
  constraint special_advances_closed_check check (
    (status = 'closed') = (closed_at is not null)
    and (status <> 'closed' or (closed_reason is not null and char_length(closed_reason) between 1 and 500))),
  constraint special_advances_reference_once unique (place_id, livemode, paid_reference)
);

comment on table public.special_advances is
  'MESITA-7718: what Mesita paid a place up front (paid_cents) and how much credit that bought the right to sell (face_cents). Each Special voucher sold takes its credit (price and bonus) out of one advance, never split across two (sold_cents); credit given back returns to it. selling → sold_out when a special_small no longer fits → selling again on a give-back; paused by an admin (sells nothing, still takes give-backs); closed by an admin or with the Commerce account (final, takes no give-back; the face left is no longer Mesita''s to sell and the place owes nothing). A late payment may take sold_cents past face_cents. EF-only.';
comment on column public.special_advances.livemode is
  'MESITA-7718: the Stripe mode of the special line this advance sells under. Never taken from a client.';
comment on column public.special_advances.face_cents is
  'MESITA-7718: the credit this advance may sell, in hundredths of currency. Twice paid_cents unless the admin said otherwise; never under paid_cents.';
comment on column public.special_advances.sold_cents is
  'MESITA-7718: the credit sold out of this advance (price and bonus of each Special purchase that holds it), a purchase still being paid included. Moved only under the place''s money lock (wallet_purchase_cap).';
comment on column public.special_advances.paid_reference is
  'MESITA-7718: the reference of the payment Mesita made to the place. Admin only: never logged, never written to an audit row, never sent to a place. One advance per place, mode and reference.';
comment on column public.special_advances.created_by is
  'MESITA-7718: the admin (auth user id) who recorded it. No foreign key: a record of who, kept after the account is gone.';

create index special_advances_selling_idx on public.special_advances (place_id, livemode) where status = 'selling';
create index special_advances_account_idx on public.special_advances (commerce_account_id, livemode);

alter table public.special_advances enable row level security;
revoke all on table public.special_advances from public, anon, authenticated;
grant all on table public.special_advances to service_role;

-- The Commerce account is stamped and fixed as on the six money tables
-- (MESITA-7123): an advance belongs to the account that was open when it was
-- recorded, and never moves.
create trigger special_advances_stamp_account before insert on public.special_advances
  for each row execute function internal.commerce_account_stamp();
create trigger special_advances_account_fixed before update of commerce_account_id on public.special_advances
  for each row when (old.commerce_account_id is distinct from new.commerce_account_id)
  execute function internal.commerce_account_fixed();

create or replace function internal.special_advances_guard()
 returns trigger
 language plpgsql
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if (new.place_id, new.livemode, new.paid_cents, new.face_cents, new.currency, new.paid_reference, new.created_by, new.created_at)
     is distinct from
     (old.place_id, old.livemode, old.paid_cents, old.face_cents, old.currency, old.paid_reference, old.created_by, old.created_at) then
    raise exception 'special_advances: what was paid and what it bought never change' using errcode = 'check_violation';
  end if;
  if old.status = 'closed' and new.status <> 'closed' then
    raise exception 'special_advances: a closed advance stays closed' using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;
revoke all on function internal.special_advances_guard() from public, anon, authenticated;
comment on function internal.special_advances_guard() is
  'MESITA-7718: BEFORE UPDATE on special_advances. The place, the mode, what was paid, the face, the currency and the reference never change; closed is final.';
create trigger special_advances_guard before update on public.special_advances
  for each row execute function internal.special_advances_guard();

-- ── 4. The purchase's Special columns, and the two keys ────────────────────

alter table public.wallet_purchases
  add column special_advance_id uuid references public.special_advances (id) on delete restrict,
  add column given_back_cents bigint not null default 0,
  add column share_owed_cents bigint,
  add column share_return_owed_cents bigint,
  add column share_return_settled_cents bigint not null default 0,
  add column share_return_settled_at timestamptz,
  add column share_return_reference text;

comment on column public.wallet_purchases.special_advance_id is
  'MESITA-7718: the advance a Special purchase takes its credit from. Set by wallet_open_purchase on a Special key, null on every other row, never changed.';
comment on column public.wallet_purchases.given_back_cents is
  'MESITA-7718: how much of this purchase''s credit (price and bonus) went back to its advance: all of it when the purchase expired or failed, the credit reversed on a refund or a lost dispute. Never over the credit sold; back to 0 when a payment arrives late and takes the credit again. Written by internal.special_give_back and wallet_credit_purchase.';
comment on column public.wallet_purchases.share_owed_cents is
  'MESITA-7718: Mesita''s share of a Special purchase that was paid on a charge that did not carry it (fee_collected is not application_fee): the place owes it. Null when nothing is owed. Lowered by a refund, like the fee of any other row.';
comment on column public.wallet_purchases.share_return_owed_cents is
  'MESITA-7718: what Mesita still owes the place back of its share after a refund or a lost dispute: share × credit reversed ÷ credit sold, floored, less what Stripe returned (fee_refunded_cents) and what an admin settled (share_return_settled_cents). No code returns it: it clears through application_fee.refunded (special_fee_refunded_apply) or an admin''s settlement (special_share_return_settle). Null when the purchase was never reversed.';
comment on column public.wallet_purchases.share_return_settled_cents is
  'MESITA-7718: the part of the share owed back that an admin settled by hand, with share_return_reference.';
comment on column public.wallet_purchases.share_return_reference is
  'MESITA-7718: the reference of the payment that settled the share owed back. Admin only.';

alter table public.wallet_purchases
  add constraint wallet_purchases_given_back_check
    check (given_back_cents >= 0 and given_back_cents <= amount_cents::bigint + coalesce(bonus_cents, 0)),
  add constraint wallet_purchases_share_amounts_check
    check (coalesce(share_owed_cents, 0) >= 0 and coalesce(share_return_owed_cents, 0) >= 0 and share_return_settled_cents >= 0),
  add constraint wallet_purchases_special_advance_check
    check (internal.voucher_is_special(voucher) = (special_advance_id is not null));

create index wallet_purchases_special_advance_idx on public.wallet_purchases (special_advance_id)
  where special_advance_id is not null;

-- The two keys. Added NOT VALID, then validated: the scan takes no lock that
-- stops a sale.
alter table public.wallet_purchases drop constraint if exists wallet_purchases_voucher_check;
alter table public.wallet_purchases add constraint wallet_purchases_voucher_check
  check (voucher is null or voucher in ('voucher_200', 'voucher_1000', 'voucher_5000', 'bid', 'special_small', 'special_big')) not valid;
alter table public.wallet_purchases validate constraint wallet_purchases_voucher_check;

-- application_fee.refunded, once per Stripe event.
create table public.special_share_events (
  event_id text primary key check (char_length(event_id) between 1 and 255),
  purchase_id uuid not null references public.wallet_purchases (id) on delete cascade,
  fee_refunded_cents bigint not null check (fee_refunded_cents >= 0),
  applied_cents bigint not null check (applied_cents >= 0),
  created_at timestamptz not null default now()
);
comment on table public.special_share_events is
  'MESITA-7718: the application_fee.refunded events applied to a Special purchase, one row per Stripe event id, so a replay writes nothing. fee_refunded_cents is what the event stated (cumulative), applied_cents what it cleared of share_return_owed_cents. EF-only.';
create index special_share_events_purchase_idx on public.special_share_events (purchase_id);
alter table public.special_share_events enable row level security;
revoke all on table public.special_share_events from public, anon, authenticated;
grant all on table public.special_share_events to service_role;

-- ── 5. What a place's Special capacity is used by ──────────────────────────

create or replace function internal.special_status_fit(p_face_cents bigint, p_sold_cents bigint, p_currency text)
 returns text
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select case when p_face_cents - p_sold_cents >= coalesce(internal.special_voucher_credit('special_small', p_currency), 1)
              then 'selling' else 'sold_out' end;
$function$;
revoke all on function internal.special_status_fit(bigint, bigint, text) from public, anon, authenticated;
comment on function internal.special_status_fit(bigint, bigint, text) is
  'MESITA-7718: selling while one more special_small (price and bonus) fits in what the advance has left, else sold_out. Asked every time sold_cents moves on an advance that is selling or sold out.';

create or replace function internal.special_use(p_commerce_account_id uuid, p_currency text, p_livemode boolean)
 returns table(linked_owed_cents bigint, in_flight_cents bigint, open_face_cents bigint)
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select
    -- Credit on the ledger that is linked to the account's special lines.
    greatest(coalesce((select sum(k.amount_cents)
                         from public.place_credit_lines l
                         join public.wallet_entry_lines k on k.line_id = l.id
                        where l.commerce_account_id = p_commerce_account_id and l.livemode = p_livemode
                          and l.currency = p_currency and l.kind = 'special'), 0), 0)::bigint,
    -- Special credit sold and not on the ledger yet: a purchase still being
    -- paid, or under review and never paid. It sits in its advance's sold_cents.
    coalesce((select sum(w.amount_cents::bigint + coalesce(w.bonus_cents, 0) - w.given_back_cents)
                from public.wallet_purchases w
               where w.commerce_account_id = p_commerce_account_id and w.livemode = p_livemode
                 and w.currency = p_currency and w.special_advance_id is not null
                 and (w.status in ('opening', 'open') or (w.status = 'needs_review' and w.paid_at is null))), 0)::bigint,
    -- What the advances that are not closed may still sell.
    coalesce((select sum(greatest(a.face_cents - a.sold_cents, 0))
                from public.special_advances a
               where a.commerce_account_id = p_commerce_account_id and a.livemode = p_livemode
                 and a.currency = p_currency and a.status <> 'closed'), 0)::bigint;
$function$;
revoke all on function internal.special_use(uuid, text, boolean) from public, anon, authenticated;
comment on function internal.special_use(uuid, text, boolean) is
  'MESITA-7718: the three sums a Commerce account''s Special capacity is used by: credit linked to its special lines, Special credit sold and still being paid, and the face its open advances may still sell. Recording an advance is refused when these plus the new face pass the live special limit.';

create or replace function internal.special_place_stop(p_place_id uuid, p_livemode boolean)
 returns text
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select case
    when exists (select 1 from public.loyalty_cards_contracts c
                  where c.commerce_account_id = internal.commerce_account_open_id(p_place_id)
                    and c.ended_at is null and not c.owner_current) then 'owner_not_current'
    when exists (select 1 from public.loyalty_cards_contracts c
                  where c.commerce_account_id = internal.commerce_account_open_id(p_place_id)
                    and c.ended_at is null and internal.commerce_guarantor_missing(c.id)) then 'guarantor_missing'
    when internal.place_closing(p_place_id) then 'place_closing'
    when coalesce(public.place_special_limit(p_place_id, p_livemode), 0) <= 0 then 'no_special_capacity'
  end;
$function$;
revoke all on function internal.special_place_stop(uuid, boolean) from public, anon, authenticated;
comment on function internal.special_place_stop(uuid, boolean) is
  'MESITA-7718: why a place sells no Special voucher now, in the order the sale asks: owner_not_current, guarantor_missing, place_closing, no_special_capacity (no live special line); null when none applies. The same stops a standard sale reads, plus the special limit. The two switches are asked apart.';

-- ── 6. Standard outstanding ────────────────────────────────────────────────

create or replace function public.place_standard_outstanding(p_place_id uuid, p_currency text, p_livemode boolean)
 returns bigint
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  -- Never under zero: a spend may have repaid standard credit that is refunded
  -- later, and room above the standard limit is never opened by that.
  select greatest(public.wallet_place_outstanding(p_place_id, p_currency, p_livemode)::bigint
         - coalesce((select sum(k.amount_cents)
                       from public.place_credit_lines l
                       join public.wallet_entry_lines k on k.line_id = l.id
                      where l.commerce_account_id = a.id and l.livemode = p_livemode
                        and l.currency = p_currency and l.kind = 'special'), 0)::bigint
         -- The same window internal.commerce_account_outstanding counts a
         -- purchase still being paid for, so the two cancel exactly.
         - coalesce((select sum(w.amount_cents::bigint + coalesce(w.bonus_cents, 0))
                       from public.wallet_purchases w
                      where w.commerce_account_id = a.id and w.livemode = p_livemode and w.currency = p_currency
                        and w.special_advance_id is not null
                        and w.status in ('opening', 'open')
                        and w.created_at > now() - make_interval(mins => coalesce(w.pay_window_minutes, 10) + 20)), 0)::bigint, 0)::bigint
    from (select internal.commerce_account_open_id(p_place_id) as id) a;
$function$;
revoke all on function public.place_standard_outstanding(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.place_standard_outstanding(uuid, text, boolean) to service_role;
comment on function public.place_standard_outstanding(uuid, text, boolean) is
  'MESITA-7718: the credit a place owes its guests that counts against its STANDARD limit: everything it owes (wallet_place_outstanding, left whole) less the credit linked to its special lines and less the Special purchases still being paid. With no special line and no Special purchase it equals wallet_place_outstanding. Read by the standard check of wallet_open_purchase, place_credit_room_batch and wallet_bid_place_room. A spend repays the oldest owed line of either kind, so the split can drift from what was really spent; it is floored at zero, and the summed check bounds the total. Raises 22023 on a currency that is not three lower-case letters, as wallet_place_outstanding does. Service role only.';

-- The two readers of a place's standard room move to it. Patched in place:
-- place_credit_room_batch carries two later patches (MESITA-7125 guarantor
-- missing, MESITA-7447 place closing) that a re-creation would undo.
do $patch$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('public.place_credit_room_batch(uuid[], boolean)'::regprocedure,
       'public.wallet_place_outstanding(p.id, lower(p.currency), p_livemode)::bigint,',
       'public.place_standard_outstanding(p.id, lower(p.currency), p_livemode),'),
      ('public.wallet_bid_place_room(uuid, boolean)'::regprocedure,
       'v_limit - public.wallet_place_outstanding(p_place_id, v_currency, p_livemode)',
       'v_limit - public.place_standard_outstanding(p_place_id, v_currency, p_livemode)')
    ) as t (f, v_old, v_new)
  loop
    v_def := pg_get_functiondef(r.f);
    if (length(v_def) - length(replace(v_def, r.v_old, ''))) <> length(r.v_old) then
      raise exception 'MESITA-7718: % no longer reads the known way', r.f;
    end if;
    execute replace(v_def, r.v_old, r.v_new);
  end loop;
end
$patch$;

comment on function public.wallet_bid_place_room(uuid, boolean) is
  'MESITA-7662, MESITA-7718: the room a place has for more credit of its own now, in hundredths of its own currency: its balance limit (place_credit_limit_info) less its standard outstanding credit (place_standard_outstanding: Special credit takes none of it), never under 0; 0 for a place with no limit. A place''s bids left for a size is this divided by that size''s full credit (price plus bonus), rounded down: bids have no cap of their own, so they share the room standard vouchers use. Service role only.';

-- ── 7. "N left" ────────────────────────────────────────────────────────────

create or replace function public.place_special_left_batch(p_place_ids uuid[], p_livemode boolean)
 returns table(place_id uuid, special_small_left integer, special_big_left integer)
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select p.id,
         case when s.stop is null then coalesce((
           select sum(greatest(a.face_cents - a.sold_cents, 0) / nullif(c.small_cents, 0))
             from public.special_advances a
            where a.commerce_account_id = s.account_id and a.livemode = p_livemode
              and a.status = 'selling' and a.currency = lower(p.currency)), 0)::integer else 0 end,
         case when s.stop is null then coalesce((
           select sum(greatest(a.face_cents - a.sold_cents, 0) / nullif(c.big_cents, 0))
             from public.special_advances a
            where a.commerce_account_id = s.account_id and a.livemode = p_livemode
              and a.status = 'selling' and a.currency = lower(p.currency)), 0)::integer else 0 end
    from (select distinct unnest(coalesce(p_place_ids, '{}'::uuid[])) as id) ids
    join public.places p on p.id = ids.id
   cross join lateral (select internal.commerce_account_open_id(p.id) as account_id,
                              internal.special_place_stop(p.id, p_livemode) as stop) s
   cross join lateral (select internal.special_voucher_credit('special_small', p.currency) as small_cents,
                              internal.special_voucher_credit('special_big', p.currency) as big_cents) c;
$function$;
revoke all on function public.place_special_left_batch(uuid[], boolean) from public, anon, authenticated;
grant execute on function public.place_special_left_batch(uuid[], boolean) to service_role;
comment on function public.place_special_left_batch(uuid[], boolean) is
  'MESITA-7718: how many Special vouchers of each key a place can still sell: whole vouchers (price and bonus at today''s terms) that fit in its selling advances, each counted whole within one advance, never across two. 0 for a place that sells none now (internal.special_place_stop). The two switches are the caller''s to read. The twin of place_credit_room_batch for Special. Service role only.';

-- ── 8. The sale ────────────────────────────────────────────────────────────

-- wallet_open_purchase as it stands (20270207170000; A1 left it untouched), plus:
--   · a Special voucher is bought alone (special_alone);
--   · the Special branch, under the same per-place lock;
--   · the standard check reads place_standard_outstanding for the standard
--     limit;
--   · the summed check (the rule A1 said arrives with the Special sale):
--     everything owed plus this basket never passes the balance limit plus
--     the Special capacity. With no live special line and no Special
--     purchase both conditions are the one that stood, so nothing that passed
--     is refused and nothing that was refused passes.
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
  v_units text[];
  v_twin uuid;
  v_credit bigint;
  v_outstanding bigint;
  v_account uuid;
  v_limit bigint;
  v_total bigint;
  v_lead uuid;
  -- MESITA-7718: the Special branch.
  v_special boolean := internal.voucher_is_special(p_lead ->> 'voucher');
  v_stop text;
  v_price bigint;
  v_bonus bigint;
  v_share bigint;
  v_advance public.special_advances;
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
  -- Commerce account's.
  v_account := internal.commerce_account_open_id(v_place);
  -- MESITA-7718: one Special unit per purchase, and never beside another
  -- voucher. Asked of the request alone, before anything is read.
  if (v_special and jsonb_array_length(coalesce(p_followers, '[]'::jsonb)) > 0)
     or exists (select 1 from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x
                 where internal.voucher_is_special(x ->> 'voucher')) then
    return jsonb_build_object('ok', false, 'code', 'special_alone', 'field', 'items');
  end if;
  -- The same request again: the caller resumes its own row.
  if exists (select 1 from public.wallet_purchases
              where consumer_id = v_consumer and request_id = (p_lead ->> 'request_id')::uuid) then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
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
  select coalesce(sum((x ->> 'amount_cents')::bigint + coalesce((x ->> 'bonus_cents')::bigint, 0)), 0)
    into v_credit
    from jsonb_array_elements(v_rows) x;
  -- Everything the place owes its guests, whatever capacity it was sold under.
  v_outstanding := public.wallet_place_outstanding(v_place, p_lead ->> 'currency', v_livemode);

  if v_special then
    -- MESITA-7718: the Special sale. It reads Special capacity and an
    -- advance, never the standard limit: p_limit_cents is not read here.
    -- Nothing is written before the last refusal: a refusal returns, and a
    -- return commits.
    if not internal.collect_special_share() then
      return jsonb_build_object('ok', false, 'code', 'special_off');
    end if;
    -- Owner not current, guarantor missing, place closing, then no live
    -- special line (never one, or its Commerce account ended).
    v_stop := internal.special_place_stop(v_place, v_livemode);
    if v_stop is not null then
      return jsonb_build_object('ok', false, 'code', 'special_unavailable', 'reason', v_stop);
    end if;
    -- The bonus and Mesita's share are special_config's, recomputed here: a
    -- row that disagrees is refused, never repaired.
    v_price := (p_lead ->> 'amount_cents')::bigint;
    v_bonus := floor(v_price::numeric * internal.special_config_bps('bonus_bps') / 10000)::bigint;
    v_share := floor(v_price::numeric * (10000 - internal.special_config_bps('place_share_bps')) / 10000)::bigint;
    if v_price is null or v_price <= 0 or coalesce((p_lead ->> 'bonus_cents')::bigint, 0) <> v_bonus then
      return jsonb_build_object('ok', false, 'code', 'share_mismatch', 'field', 'bonus_cents', 'expected_cents', v_bonus);
    end if;
    if (p_lead ->> 'application_fee_cents') is null or (p_lead ->> 'application_fee_cents')::bigint <> v_share then
      return jsonb_build_object('ok', false, 'code', 'share_mismatch', 'field', 'application_fee_cents', 'expected_cents', v_share);
    end if;
    -- The oldest selling advance with room for the whole voucher (price and
    -- bonus). A voucher is never split across two advances.
    select * into v_advance
      from public.special_advances a
     where a.commerce_account_id = v_account
       and a.livemode = v_livemode
       and a.currency = p_lead ->> 'currency'
       and a.status = 'selling'
       and a.face_cents - a.sold_cents >= v_credit
     order by a.created_at, a.id
     limit 1
       for update;
    if not found then
      return jsonb_build_object('ok', false, 'code', 'special_sold_out', 'voucher', p_lead ->> 'voucher',
        'left_count', coalesce((select sum(greatest(a.face_cents - a.sold_cents, 0) / v_credit)
                                  from public.special_advances a
                                 where a.commerce_account_id = v_account and a.livemode = v_livemode
                                   and a.currency = p_lead ->> 'currency' and a.status = 'selling'), 0)::integer);
    end if;
    -- The summed check: Standard and Special capacity together cap
    -- everything the place owes. The standard check itself is skipped.
    v_total := coalesce(public.place_credit_limit(v_place, v_livemode), 0) + public.place_special_limit(v_place, v_livemode);
    if v_outstanding + v_credit > v_total then
      return jsonb_build_object('ok', false, 'code', 'place_cap');
    end if;
  else
    -- MESITA-5409: the limit is read here, inside the lock, so a buy that read
    -- a limit before an End cannot pass after it. The caller's value is a
    -- hint that can only lower it.
    v_limit := public.place_credit_limit(v_place, v_livemode);
    -- MESITA-7718: the summed check. Standard and Special capacity together
    -- cap everything the place owes its guests. With no live special line this
    -- is the standard limit, so it refuses nothing the line below does not.
    v_total := v_limit + public.place_special_limit(v_place, v_livemode);
    if p_limit_cents is not null then v_limit := least(v_limit, p_limit_cents); end if;
    -- MESITA-7108: a new owner has not signed the Commerce account yet, so the
    -- place sells no credit (vouchers and bids both open here). Its lines, its
    -- switches and the credit guests hold stay as they are.
    if internal.place_closing(v_place) or exists (select 1 from public.loyalty_cards_contracts c
                where c.commerce_account_id = v_account and c.ended_at is null and (not c.owner_current or internal.commerce_guarantor_missing(c.id))) then
      v_limit := 0;
    end if;
    -- MESITA-7718: the standard limit is asked of the standard outstanding
    -- (Special credit takes none of it); the two together of everything owed.
    if v_limit is null
       or public.place_standard_outstanding(v_place, p_lead ->> 'currency', v_livemode) + v_credit > v_limit
       or v_outstanding + v_credit > v_total then
      return jsonb_build_object('ok', false, 'code', 'place_cap');
    end if;
  end if;
  -- MESITA-7247: and the guest's own limit here, under the same lock. A
  -- Special voucher counts toward it like any other.
  declare
    g record;
  begin
    select * into g from public.guest_credit_room(v_consumer, v_place, p_lead ->> 'currency', v_livemode);
    if g.limit_cents is null or g.held_cents + v_credit > g.limit_cents then
      return jsonb_build_object('ok', false, 'code', 'guest_cap', 'held_cents', g.held_cents, 'limit_cents', g.limit_cents);
    end if;
  end;
  begin
    -- MESITA-7718: the advance gives its credit in the same block as the
    -- rows, so a unique_violation below undoes both.
    if v_special then
      update public.special_advances
         set sold_cents = sold_cents + v_credit,
             status = internal.special_status_fit(face_cents, sold_cents + v_credit, currency),
             updated_at = now()
       where id = v_advance.id;
    end if;
    insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                         stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                         request_id, pay_source, pay_with, origin, pay_window_minutes,
                                         special_advance_id)
    values ((p_lead ->> 'consumer_id')::uuid, v_place, (p_lead ->> 'amount_cents')::integer, p_lead ->> 'currency',
            'opening', v_livemode, p_lead ->> 'stripe_account_id', p_lead ->> 'voucher',
            (p_lead ->> 'bonus_cents')::integer, (p_lead ->> 'application_fee_cents')::integer,
            (p_lead ->> 'request_id')::uuid, coalesce(p_lead ->> 'pay_source', 'card'), p_lead ->> 'pay_with',
            p_lead ->> 'origin', v_window,
            case when v_special then v_advance.id end)
    returning id into v_lead;
    for r in select x from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x loop
      insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                           stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                           basket_lead_id, pay_source, pay_with, origin, pay_window_minutes)
      values ((r ->> 'consumer_id')::uuid, v_place, (r ->> 'amount_cents')::integer, r ->> 'currency',
              'opening', (r ->> 'livemode')::boolean, r ->> 'stripe_account_id', r ->> 'voucher',
              (r ->> 'bonus_cents')::integer, (r ->> 'application_fee_cents')::integer,
              v_lead, coalesce(r ->> 'pay_source', 'card'), r ->> 'pay_with', p_lead ->> 'origin', v_window);
    end loop;
  exception when unique_violation then
    -- All or nothing: the block's rows are rolled back. It is the request_id
    -- of a buy already open: the caller resumes its own row.
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end;
  return jsonb_build_object('ok', true, 'purchase_id', v_lead);
end;
$function$;
comment on function public.wallet_open_purchase(jsonb, jsonb, bigint) is
  'MESITA-5552, MESITA-7712, MESITA-7718: opens a voucher or bid purchase under the place''s money lock (wallet_purchase_cap): the checks and the rows are one step. Answers { ok: true, purchase_id } or { ok: false, code }. Codes: duplicate (the same request, or an open twin with purchase_id and twin), place_cap (not enough room: the standard limit over the standard outstanding, or the two capacities together over everything owed), guest_cap (with held_cents and limit_cents). For a Special lead (voucher special_small or special_big, bought alone): special_alone (field items), special_off (money_config.collect_special_share is off), special_unavailable (with reason: owner_not_current, guarantor_missing, place_closing, no_special_capacity), share_mismatch (bonus_cents or application_fee_cents is not special_config''s; with field and expected_cents), special_sold_out (no selling advance has room for the whole voucher; with voucher and left_count; nothing written). A Special sale skips the standard limit, ignores p_limit_cents, takes its credit from the oldest selling advance and writes special_advance_id. Callers: voucher-open.ts, wallet_bid_accept_open. Service role only.';

-- ── 9. The ledger links, by the purchase's kind ────────────────────────────

-- internal.wallet_entry_link_lines as A1 left it (20270211180100), plus:
--   · credit added by a Special purchase draws on special lines only; every
--     other issuance on standard lines only, as before;
--   · a reversal of a Special purchase first unlinks from the lines its own
--     issuance drew on, up to what each still owes, then repays the oldest
--     owed line; a reversal of any other purchase repays standard lines only,
--     as before;
--   · a spend repays the oldest owed line of either kind. It carries no kind
--     of its own (credit is fungible), so the split between the two
--     capacities can drift from what was really spent; the summed check
--     bounds it. With no special line a spend links exactly as before.
create or replace function internal.wallet_entry_link_lines(p_entry public.wallet_entries)
 returns void
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_left bigint := abs(p_entry.amount_cents);
  v_take bigint;
  v_special boolean := false;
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

  -- MESITA-7718: the entry's kind is its purchase's. The ledger kind says
  -- nothing: 'voucher' and 'bonus' are written for every voucher alike.
  if p_entry.purchase_id is not null then
    select internal.voucher_is_special(w.voucher) into v_special
      from public.wallet_purchases w where w.id = p_entry.purchase_id;
    v_special := coalesce(v_special, false);
  end if;

  if p_entry.amount_cents > 0 then
    -- Issuance: the oldest live line of the purchase's kind with room
    -- (MESITA-6751: accepted only). Special credit never draws on a standard
    -- line, nor the reverse; what no line of its kind can hold is a link with
    -- no line.
    for r in
      select l.id,
             l.local_cents - coalesce((select sum(k.amount_cents) from public.wallet_entry_lines k where k.line_id = l.id), 0) as room_cents
        from public.place_credit_lines l
       where l.commerce_account_id = p_entry.commerce_account_id
         and l.livemode = p_entry.livemode
         and l.currency = p_entry.currency
         and l.kind = case when v_special then 'special' else 'standard' end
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
    -- MESITA-7718: a reversal of a Special purchase gives back first to the
    -- special lines its own issuance drew on, each up to what this purchase
    -- still has on it and to what the line still owes (a spend may have
    -- repaid it since). No line goes below zero.
    if v_special and p_entry.kind = 'reversal' then
      for r in
        select l.id, least(own.cents, b.owed_cents) as take_cents
          from (select k.line_id, sum(k.amount_cents) as cents
                  from public.wallet_entry_lines k
                  join public.wallet_entries e on e.id = k.entry_id
                 where e.purchase_id = p_entry.purchase_id and k.line_id is not null
                 group by k.line_id) own
          join public.place_credit_lines l on l.id = own.line_id and l.kind = 'special'
         cross join lateral (select coalesce(sum(k.amount_cents), 0) as owed_cents
                               from public.wallet_entry_lines k where k.line_id = l.id) b
         where own.cents > 0 and b.owed_cents > 0
         order by l.signed_at, l.id
      loop
        exit when v_left = 0;
        v_take := least(v_left, r.take_cents);
        if v_take > 0 then
          insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, -v_take);
          v_left := v_left - v_take;
        end if;
      end loop;
    end if;
    -- Then the oldest line that is owed, ended or not: of either kind for a
    -- spend and for the rest of a Special reversal; standard only for a
    -- reversal of any other purchase, so a standard refund never frees
    -- Special capacity.
    for r in
      select l.id, b.owed_cents
        from public.place_credit_lines l
        cross join lateral (select coalesce(sum(k.amount_cents), 0) as owed_cents
                              from public.wallet_entry_lines k where k.line_id = l.id) b
       where l.commerce_account_id = p_entry.commerce_account_id
         and l.livemode = p_entry.livemode
         and l.currency = p_entry.currency
         and (l.kind = 'standard' or v_special or p_entry.purchase_id is null)
         and b.owed_cents > 0
       order by l.signed_at, l.id
    loop
      exit when v_left = 0;
      v_take := least(v_left, r.owed_cents);
      -- A Special reversal may have linked this line above already: one link
      -- per entry and line, so the two parts add up.
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, -v_take)
      on conflict on constraint wallet_entry_lines_once
        do update set amount_cents = public.wallet_entry_lines.amount_cents + excluded.amount_cents;
      v_left := v_left - v_take;
    end loop;
    if v_left > 0 then
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, -v_left);
    end if;
  end if;
end;
$function$;
comment on function internal.wallet_entry_link_lines(public.wallet_entries) is
  'MESITA-5590, MESITA-7712, MESITA-7718: writes one ledger entry''s links (wallet_entry_lines) under the place''s lock (wallet_purchase_cap, the buy''s). The entry''s kind is its purchase''s (internal.voucher_is_special). Credit added draws on the oldest live line of that kind with room (signed_at, id): special for a Special purchase, standard for every other. Credit removed: a reversal of a Special purchase unlinks first from its own issuance''s special lines, each clamped at what it still owes, then repays the oldest owed line; a reversal of any other purchase repays the oldest owed standard line; a spend repays the oldest owed line of either kind. The part no line can hold is a link with no line. Gift entries write none; an entry that has links is left alone. Called by the trigger wallet_entries_link_lines and by the backfill.';

-- ── 10. The give-back ──────────────────────────────────────────────────────

create or replace function internal.special_give_back(p_purchase_id uuid, p_credit_cents bigint)
 returns bigint
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v public.wallet_purchases;
  a public.special_advances;
  v_give bigint;
begin
  -- The purchase row first (every caller already holds it), then the place's
  -- money lock, then the advance row: the order the buy and the credit take.
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found or v.special_advance_id is null or coalesce(p_credit_cents, 0) <= 0 then
    return 0;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v.place_id::text, 0));
  -- Never more than the credit this purchase sold: a second call gives nothing.
  v_give := least(p_credit_cents, v.amount_cents::bigint + coalesce(v.bonus_cents, 0) - v.given_back_cents);
  if v_give <= 0 then
    return 0;
  end if;
  select * into a from public.special_advances where id = v.special_advance_id for update;
  -- A closed advance takes nothing back, and a missing one has nowhere to
  -- put it: skipped, never an error.
  if not found or a.status = 'closed' then
    return 0;
  end if;
  v_give := least(v_give, a.sold_cents);
  if v_give <= 0 then
    return 0;
  end if;
  update public.special_advances
     set sold_cents = sold_cents - v_give,
         -- A paused advance stays paused: it takes the credit and sells none.
         status = case when status in ('selling', 'sold_out')
                       then internal.special_status_fit(face_cents, sold_cents - v_give, currency) else status end,
         updated_at = now()
   where id = a.id;
  update public.wallet_purchases set given_back_cents = given_back_cents + v_give where id = v.id;
  return v_give;
end;
$function$;
revoke all on function internal.special_give_back(uuid, bigint) from public, anon, authenticated;
comment on function internal.special_give_back(uuid, bigint) is
  'MESITA-7718: gives up to p_credit_cents of a Special purchase''s credit back to its advance, and answers how much it gave. Takes the purchase row, then the place''s money lock (wallet_purchase_cap), then the advance row. Never more than the credit the purchase sold less what it already gave back (given_back_cents), so a second call gives 0. A closed or missing advance is skipped (0), never an error; a paused one takes it. An advance that was sold out sells again once a special_small fits. Called by the trigger wallet_purchases_special_give_back (expired, failed) and by internal.special_reversal_apply (refund, lost dispute). A gift never comes here.';

create or replace function internal.wallet_purchases_special_give_back()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  -- The credit a purchase held and never paid for goes back, all of it. A
  -- failure here never stops the purchase from ending: it is a warning, and
  -- cron-wallet-reconcile reports the purchase that ended without it.
  begin
    perform internal.special_give_back(new.id, new.amount_cents::bigint + coalesce(new.bonus_cents, 0));
  exception when others then
    raise warning 'special_give_back: nothing given back for purchase %: %', new.id, sqlerrm;
  end;
  return null;
end;
$function$;
revoke all on function internal.wallet_purchases_special_give_back() from public, anon, authenticated;
comment on function internal.wallet_purchases_special_give_back() is
  'MESITA-7718: AFTER UPDATE OF status on wallet_purchases, for a Special purchase that becomes expired or failed: its credit goes back to its advance (internal.special_give_back). These two moves are direct updates by the Edge Functions and the settle cron, so the trigger is the one place that sees them all. under review (needs_review) keeps its credit until it fails or is paid.';

create trigger wallet_purchases_special_give_back after update of status on public.wallet_purchases
  for each row
  when (new.special_advance_id is not null and new.status in ('expired', 'failed') and old.status is distinct from new.status)
  execute function internal.wallet_purchases_special_give_back();

create or replace function internal.special_share_restate(p_purchase_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v public.wallet_purchases;
  v_credit bigint;
  v_gone bigint;
begin
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found or v.special_advance_id is null then
    return;
  end if;
  v_credit := v.amount_cents::bigint + coalesce(v.bonus_cents, 0);
  if v_credit <= 0 then
    return;
  end if;
  if v.fee_collected = 'application_fee' then
    -- The credit of this purchase that is gone: everything reversed so far,
    -- whoever wrote it (a refund, a lost dispute, a gift that came back and
    -- paid what a refund could not). A purchase that never put credit on the
    -- ledger has no reversal: the refunded part of its price stands for it.
    if exists (select 1 from public.wallet_entries e
                where e.purchase_id = v.id and e.amount_cents > 0 and e.kind in ('voucher', 'prepay', 'bonus')) then
      select least(coalesce(-sum(e.amount_cents), 0), v_credit) into v_gone
        from public.wallet_entries e
       where e.purchase_id = v.id and e.kind = 'reversal';
    else
      v_gone := case when v.amount_cents > 0
                     then least(v_credit * least(v.refunded_cents, v.amount_cents) / v.amount_cents, v_credit) else 0 end;
    end if;
    -- Mesita took its share at the charge and no code returns it: what it
    -- owes the place back is the share of the credit gone, less what Stripe
    -- says came back and what an admin settled. Never touched before the
    -- first reversal (null stays null).
    update public.wallet_purchases w
       set share_return_owed_cents = x.owed
      from (select greatest(floor(v.application_fee_cents::numeric * v_gone / v_credit)::bigint
                            - v.fee_refunded_cents - v.share_return_settled_cents, 0) as owed) x
     where w.id = v.id
       and (w.share_return_owed_cents is not null or x.owed > 0)
       and w.share_return_owed_cents is distinct from x.owed;
  else
    -- The charge carried no share: the place owes it, less the refunded part
    -- (fee_refunded_cents, the rule every unmarked row follows, MESITA-3461).
    update public.wallet_purchases
       set share_owed_cents = greatest(application_fee_cents - fee_refunded_cents, 0)
     where id = v.id and share_owed_cents is not null
       and share_owed_cents is distinct from greatest(application_fee_cents - fee_refunded_cents, 0);
  end if;
end;
$function$;
revoke all on function internal.special_share_restate(uuid) from public, anon, authenticated;
comment on function internal.special_share_restate(uuid) is
  'MESITA-7718: restates, from the row and the ledger, what is owed for Mesita''s share of a Special purchase. On a charge that carried the share (fee_collected application_fee): share_return_owed_cents = share × credit gone ÷ credit sold, floored, less fee_refunded_cents and less what an admin settled, never under 0; credit gone is every reversal of the purchase, or the refunded part of the price for a purchase that never put credit on the ledger. On any other charge, once paid: share_owed_cents = the share less its refunded part. The same answer whoever asks and in whatever order, so a refund, a returned gift and Stripe''s fee event agree. Does nothing for a purchase that is not Special.';

create or replace function internal.special_reversal_apply(p_purchase_id uuid, p_reversed_cents bigint)
 returns void
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v public.wallet_purchases;
begin
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found or v.special_advance_id is null then
    return;
  end if;
  -- The credit just reversed goes back to the advance (a closed one skips).
  if coalesce(p_reversed_cents, 0) > 0 then
    perform internal.special_give_back(v.id, p_reversed_cents);
  end if;
  -- A purchase refunded before it ever put credit on the ledger (under
  -- review, never paid, MESITA-6205) still holds its credit in the advance,
  -- and no reversal will ever say so: all of it goes back.
  if v.status in ('refunded', 'partly_refunded')
     and not exists (select 1 from public.wallet_entries e
                      where e.purchase_id = v.id and e.amount_cents > 0 and e.kind in ('voucher', 'prepay', 'bonus')) then
    perform internal.special_give_back(v.id, v.amount_cents::bigint + coalesce(v.bonus_cents, 0));
  end if;
  perform internal.special_share_restate(v.id);
end;
$function$;
revoke all on function internal.special_reversal_apply(uuid, bigint) from public, anon, authenticated;
comment on function internal.special_reversal_apply(uuid, bigint) is
  'MESITA-7718: after credit of a Special purchase was reversed (p_reversed_cents, just now): gives that credit back to its advance, gives back all of it for a purchase refunded before it was ever credited, and restates what is owed for Mesita''s share (internal.special_share_restate). Does nothing for a purchase that is not Special. Called by wallet_refund_purchase (refund, lost dispute) and wallet_take_back_gift (the reversal a returning gift pays).';

-- The two writers of a purchase's reversal entries call it, and the writer
-- of Stripe's returned fee restates the share. Patched in place.
do $patch$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('public.wallet_refund_purchase(uuid, integer, text)'::regprocedure,
       E'  return jsonb_build_object(''ok'', true, ''outcome'', ''applied'', ''delta_cents'', v_delta,\n',
       E'  -- MESITA-7718: a Special purchase gives the reversed credit back to its\n'
       || E'  -- advance, and what is owed for Mesita''s share is restated. No code\n'
       || E'  -- returns the share itself.\n'
       || E'  perform internal.special_reversal_apply(v.id, v_reversed::bigint);\n'
       || E'  return jsonb_build_object(''ok'', true, ''outcome'', ''applied'', ''delta_cents'', v_delta,\n'),
      ('public.wallet_take_back_gift(uuid, uuid)'::regprocedure,
       E'    v_left := v_left - v_take;\n    v_recovered := v_recovered + v_take;\n',
       E'    -- MESITA-7718: the same for the reversal this gift just paid.\n'
       || E'    perform internal.special_reversal_apply(p.id, v_take::bigint);\n'
       || E'    v_left := v_left - v_take;\n    v_recovered := v_recovered + v_take;\n'),
      -- The Connect receiver records Stripe's returned fee here, after the
      -- refund: what is owed back is restated at once, event or no event.
      ('public.wallet_fee_returned(uuid, integer)'::regprocedure,
       E'  return jsonb_build_object(''ok'', true, ''outcome'', ''recorded'', ''fee_refunded_cents'', v_new);\n',
       E'  -- MESITA-7718: on a Special purchase, what is owed back is restated.\n'
       || E'  perform internal.special_share_restate(v.id);\n'
       || E'  return jsonb_build_object(''ok'', true, ''outcome'', ''recorded'', ''fee_refunded_cents'', v_new);\n')
    ) as t (f, v_old, v_new)
  loop
    v_def := pg_get_functiondef(r.f);
    if (length(v_def) - length(replace(v_def, r.v_old, ''))) <> length(r.v_old) then
      raise exception 'MESITA-7718: % no longer reads the known way', r.f;
    end if;
    execute replace(v_def, r.v_old, r.v_new);
  end loop;
end
$patch$;

-- ── 11. Paid: the late re-draw and the share owed ──────────────────────────

-- wallet_credit_purchase from 20270126102500 (no later patch), plus, for a
-- Special purchase only: credit that was given back (the purchase had failed
-- or expired) is taken from the same advance again, even past its face; and
-- a purchase paid on a charge that did not carry Mesita's share owes it.
create or replace function public.wallet_credit_purchase(
  p_purchase_id uuid, p_payment_intent text, p_available_at timestamptz default null,
  p_bonus_available_at timestamptz default null)
 returns jsonb
 language plpgsql
 security definer
set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v public.wallet_purchases;
  v_kind text;
  v_at timestamptz := coalesce(p_available_at, now());
  -- A Postgres default cannot name another parameter: worked out here, so a
  -- caller that leaves the bonus time out never gets the bonus early.
  v_bonus_at timestamptz := coalesce(p_bonus_available_at,
                                     greatest(coalesce(p_available_at, now()), now() + interval '3 hours'));
  v_notification uuid;
begin
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- MESITA-6205: needs_review on a row never paid (the cron gave up on it,
  -- paid_at null, nothing uncovered) is a payment that arrived late: it is
  -- credited like an open one. already_paid is only for a row that was paid.
  if v.status in ('paid', 'refunded', 'partly_refunded')
     or (v.status = 'needs_review' and (v.paid_at is not null or v.uncovered_cents <> 0)) then
    return jsonb_build_object('ok', true, 'outcome', 'already_paid');
  end if;
  perform public.wallet_lock(v.consumer_id, v.place_id);

  -- MESITA-7718: a Special purchase whose credit went back to its advance
  -- (it failed or expired) and is paid after all takes that credit from the
  -- same advance again, even past its face: the money is taken, so the credit
  -- is never refused. The advance stops selling once a special_small no
  -- longer fits; cron-wallet-reconcile reports the amount over the face. A
  -- closed advance counts it too and stays closed. Under the place's money
  -- lock, then the advance row.
  if v.special_advance_id is not null and v.given_back_cents > 0 then
    perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v.place_id::text, 0));
    update public.special_advances
       set sold_cents = sold_cents + v.given_back_cents,
           status = case when status in ('selling', 'sold_out')
                         then internal.special_status_fit(face_cents, sold_cents + v.given_back_cents, currency) else status end,
           updated_at = now()
     where id = v.special_advance_id;
  end if;

  update public.wallet_purchases
     set status = 'paid', paid_at = now(), updated_at = now(),
         stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id),
         -- MESITA-7718: the credit is the purchase's again; and a Special
         -- purchase paid without the application-fee mark owes Mesita's share.
         given_back_cents = 0,
         share_owed_cents = case when special_advance_id is not null and fee_collected is distinct from 'application_fee'
                                 then application_fee_cents else share_owed_cents end
   where id = p_purchase_id;

  v_kind := case when v.voucher is null then 'prepay' else 'voucher' end;
  -- MESITA-5145: what the guest paid is spendable at once; the bonus lands
  -- at its own time (3 hours after the charge).
  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
  values (v.consumer_id, v.place_id, v_kind, v.amount_cents, v.currency, v.id, v.livemode, v_at);
  if v.bonus_cents > 0 then
    insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, purchase_id, livemode, available_at)
    values (v.consumer_id, v.place_id, 'bonus', v.bonus_cents, v.currency, v.id, v.livemode, v_bonus_at);
  end if;

  -- MESITA-5757: the guest is told, once per purchase, whoever credits it.
  -- A courtesy row never undoes the money: a failure is a warning, and the
  -- credit stands.
  begin
    v_notification := public.wallet_notify_purchase_credited(v.id, v_bonus_at);
  exception when others then
    raise warning 'wallet_credit_purchase: credit_arrived not written for %: %', v.id, sqlerrm;
  end;

  return jsonb_strip_nulls(jsonb_build_object(
    'ok', true, 'outcome', 'credited',
    'notification_id', v_notification,
    'consumer_id', v.consumer_id,
    'place_id', v.place_id));
end;
$function$;

-- ── 12. A special line ends only with no advance open ──────────────────────

create or replace function internal.special_line_end_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_open jsonb;
begin
  -- new.kind = 'special': the trigger's WHEN already says so.
  select jsonb_agg(jsonb_build_object('id', a.id, 'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0))
                   order by a.created_at, a.id)
    into v_open
    from public.special_advances a
   where a.commerce_account_id = new.commerce_account_id
     and a.livemode = new.livemode
     and a.status <> 'closed';
  if v_open is not null then
    raise exception 'special_advances_open: a special line ends only once its place''s advances are closed'
      using errcode = 'check_violation', detail = v_open::text;
  end if;
  return new;
end;
$function$;
revoke all on function internal.special_line_end_guard() from public, anon, authenticated;
comment on function internal.special_line_end_guard() is
  'MESITA-7718: BEFORE UPDATE OF ended_at on place_credit_lines, for a line of kind ''special'' that is being ended. Refused (special_advances_open, 23514) while an advance of its Commerce account and mode is not closed; DETAIL is the JSON list of those advances, each with its id and remaining_face_cents. A special line is only ended, never lowered. No door ends a single line today (MESITA-7407); the one that will maps this to 409.';

create trigger place_credit_lines_special_end_guard before update of ended_at on public.place_credit_lines
  for each row
  when (new.kind = 'special' and old.ended_at is null and new.ended_at is not null)
  execute function internal.special_line_end_guard();

-- ── 13. Ending the Commerce account closes its advances first ──────────────

-- commerce_account_terminate already refuses while a purchase is being paid
-- (purchase_in_flight), so by here nothing is in flight; the lines stop being
-- live with the account. Patched in place: it carries two later patches
-- (MESITA-7130).
do $patch$
declare
  v_old text := E'  update public.commerce_accounts\n     set status = case when v_owed = 0 then ''settled'' else ''payment_due'' end,\n';
  v_new text := E'  -- MESITA-7718: its advances close first. The face left is no longer\n'
             || E'  -- Mesita''s to sell, and the place owes nothing for it.\n'
             || E'  with closed as (\n'
             || E'    update public.special_advances\n'
             || E'       set status = ''closed'', closed_reason = ''commerce_account_terminated'',\n'
             || E'           closed_at = v_now, closed_by = p_by, updated_at = v_now\n'
             || E'     where commerce_account_id = a.id and status <> ''closed''\n'
             || E'    returning id, greatest(face_cents - sold_cents, 0) as left_cents\n'
             || E'  )\n'
             || E'  insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)\n'
             || E'  select ''update'', ''succeeded'', p_place_id, (select u.id from auth.users u where u.id = p_by),\n'
             || E'         ''commerce-account-terminate'',\n'
             || E'         jsonb_build_object(''special_advance_id'', c.id, ''action'', ''close'',\n'
             || E'                            ''reason'', ''commerce_account_terminated'', ''remaining_face_cents'', c.left_cents)\n'
             || E'    from closed c;\n';
  v_def text := pg_get_functiondef('public.commerce_account_terminate(uuid, uuid, bigint, boolean, uuid, text, text)'::regprocedure);
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'MESITA-7718: commerce_account_terminate no longer reads the known way';
  end if;
  execute replace(v_def, v_old, v_new || v_old);
end
$patch$;

-- ── 14. The admin doors ────────────────────────────────────────────────────

create or replace function public.special_advance_record(p_place_id uuid, p_livemode boolean, p_paid_cents bigint, p_face_cents bigint, p_paid_reference text, p_admin uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_reference text := nullif(btrim(coalesce(p_paid_reference, '')), '');
  v_face bigint := coalesce(p_face_cents, p_paid_cents * 2);
  v_currency text;
  v_account uuid;
  v_limit bigint;
  v_total_limit bigint;
  v_outstanding bigint;
  v_line_currency text;
  v_dup uuid;
  v_max bigint;
  u record;
  v_id uuid;
begin
  if p_place_id is null or p_livemode is null or p_admin is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_paid_cents is null or p_paid_cents <= 0 or p_paid_cents > 100000000000
     or v_face < p_paid_cents or v_face > 100000000000 then
    return jsonb_build_object('ok', false, 'code', 'bad_amount');
  end if;
  if v_reference is null or length(v_reference) > 200 then
    return jsonb_build_object('ok', false, 'code', 'reference_required');
  end if;
  select lower(currency) into v_currency from public.places where id = p_place_id;
  if v_currency is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- The place's money lock: no sale and no other advance moves the sums below.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  v_account := internal.commerce_account_open_id(p_place_id);
  if v_account is null then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  -- The mode is the special line's: an advance exists only under a live
  -- special line of that mode, in the place's currency.
  v_limit := coalesce(public.place_special_limit(p_place_id, p_livemode), 0);
  if v_limit <= 0 then
    select l.currency into v_line_currency
      from public.place_credit_lines l
     where l.commerce_account_id = v_account and l.livemode = p_livemode and l.kind = 'special'
       and l.status = 'approved' and l.accepted_at is not null and l.ended_at is null
       and l.currency <> v_currency
     order by l.signed_at, l.id
     limit 1;
    if v_line_currency is not null then
      return jsonb_build_object('ok', false, 'code', 'currency_mismatch',
                                'line_currency', v_line_currency, 'place_currency', v_currency);
    end if;
    return jsonb_build_object('ok', false, 'code', 'no_special_line');
  end if;
  select a.id into v_dup from public.special_advances a
   where a.place_id = p_place_id and a.livemode = p_livemode and a.paid_reference = v_reference;
  if v_dup is not null then
    return jsonb_build_object('ok', false, 'code', 'duplicate_reference', 'advance_id', v_dup);
  end if;
  -- What the Special capacity already carries, plus this face, never passes
  -- the live special limit; and everything the place owes plus this face
  -- never passes the two limits together (the summed check).
  select * into u from internal.special_use(v_account, v_currency, p_livemode);
  v_total_limit := coalesce(public.place_credit_limit(p_place_id, p_livemode), 0) + v_limit;
  v_outstanding := public.wallet_place_outstanding(p_place_id, v_currency, p_livemode);
  v_max := greatest(least(v_limit - u.linked_owed_cents - u.in_flight_cents - u.open_face_cents,
                          v_total_limit - v_outstanding), 0);
  if v_face > v_max then
    return jsonb_build_object('ok', false, 'code', 'special_limit_exceeded',
      'limit_cents', v_limit, 'linked_owed_cents', u.linked_owed_cents, 'in_flight_cents', u.in_flight_cents,
      'open_face_cents', u.open_face_cents, 'requested_face_cents', v_face, 'max_face_cents', v_max,
      'outstanding_cents', v_outstanding, 'total_limit_cents', v_total_limit);
  end if;
  begin
    -- created_at is the clock's, not the transaction's: "the oldest advance"
    -- is the one recorded first, even for two recorded in one transaction.
    insert into public.special_advances (place_id, commerce_account_id, livemode, paid_cents, face_cents, currency,
                                         paid_reference, status, created_by, created_at)
    values (p_place_id, v_account, p_livemode, p_paid_cents, v_face, v_currency, v_reference,
            internal.special_status_fit(v_face, 0, v_currency), p_admin, clock_timestamp())
    returning id into v_id;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'duplicate_reference');
  end;
  -- The audit row names the advance and its amounts, never the reference.
  insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
  values ('create', 'succeeded', p_place_id, (select x.id from auth.users x where x.id = p_admin), 'admin-special-advance-record',
    jsonb_build_object('special_advance_id', v_id, 'action', 'record', 'livemode', p_livemode,
                       'paid_cents', p_paid_cents, 'face_cents', v_face, 'currency', v_currency));
  return jsonb_build_object('ok', true, 'advance_id', v_id, 'place_id', p_place_id, 'livemode', p_livemode,
    'paid_cents', p_paid_cents, 'face_cents', v_face, 'currency', v_currency,
    'status', (select a.status from public.special_advances a where a.id = v_id),
    'limit_cents', v_limit, 'max_face_cents', v_max - v_face);
end;
$function$;
revoke all on function public.special_advance_record(uuid, boolean, bigint, bigint, text, uuid) from public, anon, authenticated;
grant execute on function public.special_advance_record(uuid, boolean, bigint, bigint, text, uuid) to service_role;
comment on function public.special_advance_record(uuid, boolean, bigint, bigint, text, uuid) is
  'MESITA-7718 (operator): records an advance, what Mesita paid a place (p_paid_cents) and the credit it may sell for it (p_face_cents; null = twice the payment), under the place''s money lock. It moves no money: the payment was made elsewhere and p_paid_reference names it. Codes: bad_request, bad_amount, reference_required, not_found, no_account (no open Commerce account), no_special_line (no live special line in that mode), currency_mismatch (the special line is in another currency than the place; with line_currency and place_currency), duplicate_reference (with advance_id), special_limit_exceeded (credit linked to the special lines + Special credit being paid + the face open advances may still sell + this face would pass the live special limit, or everything owed + this face would pass the two limits together; with limit_cents, linked_owed_cents, in_flight_cents, open_face_cents, requested_face_cents, max_face_cents, outstanding_cents, total_limit_cents). Writes an audit row without the reference. Called by admin-special-advance-record. Service role only.';

create or replace function public.special_advance_set_status(p_advance_id uuid, p_action text, p_reason text, p_admin uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_place uuid;
  a public.special_advances;
  v_status text;
begin
  if p_advance_id is null or p_admin is null or p_action is null or p_action not in ('pause', 'resume', 'close') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_action = 'close' and v_reason is null then
    return jsonb_build_object('ok', false, 'code', 'reason_required');
  end if;
  select x.place_id into v_place from public.special_advances x where x.id = p_advance_id;
  if v_place is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- The place's money lock, then the advance row: the order a sale takes.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v_place::text, 0));
  select * into a from public.special_advances where id = p_advance_id for update;
  if a.status = 'closed' then
    if p_action = 'close' then
      return jsonb_build_object('ok', true, 'already', true, 'advance_id', a.id, 'status', a.status,
                                'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0));
    end if;
    return jsonb_build_object('ok', false, 'code', 'advance_closed');
  end if;
  if p_action = 'pause' then
    if a.status = 'paused' then
      return jsonb_build_object('ok', true, 'already', true, 'advance_id', a.id, 'status', a.status,
                                'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0));
    end if;
    v_status := 'paused';
  elsif p_action = 'resume' then
    if a.status <> 'paused' then
      return jsonb_build_object('ok', false, 'code', 'not_paused', 'status', a.status);
    end if;
    v_status := internal.special_status_fit(a.face_cents, a.sold_cents, a.currency);
  else
    v_status := 'closed';
  end if;
  -- A purchase still being paid keeps its credit: closing or pausing moves no
  -- sold_cents. If it is paid, the credit stands; if it fails, a paused
  -- advance takes it back and a closed one does not.
  update public.special_advances
     set status = v_status,
         closed_reason = case when v_status = 'closed' then v_reason end,
         closed_at = case when v_status = 'closed' then now() end,
         closed_by = case when v_status = 'closed' then p_admin end,
         updated_at = now()
   where id = a.id;
  insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
  values ('update', 'succeeded', a.place_id, (select x.id from auth.users x where x.id = p_admin), 'admin-special-advance-status',
    jsonb_build_object('special_advance_id', a.id, 'action', p_action, 'status_before', a.status, 'status_after', v_status,
                       'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0), 'reason', v_reason));
  return jsonb_build_object('ok', true, 'already', false, 'advance_id', a.id, 'place_id', a.place_id, 'status', v_status,
                            'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0));
end;
$function$;
revoke all on function public.special_advance_set_status(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.special_advance_set_status(uuid, text, text, uuid) to service_role;
comment on function public.special_advance_set_status(uuid, text, text, uuid) is
  'MESITA-7718 (operator): pause, resume or close an advance, under the place''s money lock and the advance''s row lock. pause: it sells nothing and still takes give-backs. resume: back to selling, or sold_out when a special_small no longer fits. close: final, needs a reason (at most 500 characters), takes no give-back; the face left is no longer Mesita''s to sell and the place owes nothing. A purchase still being paid is untouched. Codes: bad_request, reason_required, not_found, advance_closed, not_paused (with status). A second pause or close answers ok with already true and writes nothing. Each change writes an audit row. Called by admin-special-advance-status. Service role only.';

create or replace function public.special_advances_list(p_place_id uuid, p_livemode boolean)
 returns jsonb
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with adv as (
    select a.* from public.special_advances a
     where a.livemode = p_livemode and (p_place_id is null or a.place_id = p_place_id)
  ),
  pl as (
    select p.id, p.name, lower(p.currency) as currency,
           internal.commerce_account_open_id(p.id) as account_id,
           internal.special_place_stop(p.id, p_livemode) as stop,
           coalesce(public.place_special_limit(p.id, p_livemode), 0) as limit_cents,
           internal.special_voucher_credit('special_small', p.currency) as small_cents,
           internal.special_voucher_credit('special_big', p.currency) as big_cents
      from public.places p
     where p.id = p_place_id or p.id in (select place_id from adv)
  ),
  sw as (
    select internal.collect_special_share() as collect,
           coalesce((select (c.feature_flags -> 'special_vouchers') = 'true'::jsonb
                       from public.app_config c where c.id = 1), false) as flag_on
  )
  select jsonb_build_object(
    'ok', true,
    'livemode', p_livemode,
    'flag_on', (select flag_on from sw),
    'collect_special_share', (select collect from sw),
    'config', jsonb_build_object('bonus_bps', internal.special_config_bps('bonus_bps'),
                                 'place_share_bps', internal.special_config_bps('place_share_bps')),
    -- One row per place: its Special capacity, what uses it, and every input
    -- of "does it sell now" (stop is null and both switches are on).
    'places', coalesce((
      select jsonb_agg(jsonb_build_object(
               'place_id', pl.id, 'place_name', pl.name, 'currency', pl.currency,
               'limit_cents', pl.limit_cents,
               'linked_owed_cents', u.linked_owed_cents, 'in_flight_cents', u.in_flight_cents,
               'open_face_cents', u.open_face_cents,
               'max_face_cents', greatest(pl.limit_cents - u.linked_owed_cents - u.in_flight_cents - u.open_face_cents, 0),
               'stop', pl.stop,
               'selling', pl.stop is null and (select collect and flag_on from sw),
               'share_owed_cents', coalesce((select sum(w.share_owed_cents) from public.wallet_purchases w
                                              where w.place_id = pl.id and w.livemode = p_livemode
                                                and w.special_advance_id is not null), 0),
               'share_return_owed_cents', coalesce((select sum(w.share_return_owed_cents) from public.wallet_purchases w
                                                     where w.place_id = pl.id and w.livemode = p_livemode
                                                       and w.special_advance_id is not null), 0))
             order by pl.name, pl.id)
        from pl
        left join lateral internal.special_use(pl.account_id, pl.currency, p_livemode) u on true), '[]'::jsonb),
    'advances', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a.id, 'place_id', a.place_id, 'place_name', pl.name,
               'commerce_account_id', a.commerce_account_id, 'livemode', a.livemode,
               'paid_cents', a.paid_cents, 'face_cents', a.face_cents, 'sold_cents', a.sold_cents,
               'remaining_face_cents', greatest(a.face_cents - a.sold_cents, 0),
               'over_face_cents', greatest(a.sold_cents - a.face_cents, 0),
               'currency', a.currency, 'paid_reference', a.paid_reference,
               'status', a.status, 'closed_reason', a.closed_reason, 'closed_at', a.closed_at,
               'created_by', a.created_by, 'created_at', a.created_at, 'updated_at', a.updated_at,
               -- This advance sells now: its own status, its place and the switches.
               'selling', a.status = 'selling' and a.commerce_account_id = pl.account_id
                          and pl.stop is null and (select collect and flag_on from sw),
               'special_small_left', case when a.status = 'selling'
                 then coalesce((greatest(a.face_cents - a.sold_cents, 0) / nullif(pl.small_cents, 0))::integer, 0) else 0 end,
               'special_big_left', case when a.status = 'selling'
                 then coalesce((greatest(a.face_cents - a.sold_cents, 0) / nullif(pl.big_cents, 0))::integer, 0) else 0 end,
               'purchases', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'id', w.id, 'voucher', w.voucher, 'status', w.status,
                          'amount_cents', w.amount_cents, 'bonus_cents', coalesce(w.bonus_cents, 0),
                          'credit_cents', w.amount_cents::bigint + coalesce(w.bonus_cents, 0),
                          'given_back_cents', w.given_back_cents,
                          'share_cents', w.application_fee_cents, 'fee_collected', w.fee_collected,
                          'fee_refunded_cents', w.fee_refunded_cents, 'refunded_cents', w.refunded_cents,
                          'share_owed', coalesce(w.share_owed_cents, 0),
                          'share_return_owed', coalesce(w.share_return_owed_cents, 0),
                          'share_return_settled_cents', w.share_return_settled_cents,
                          'share_return_settled_at', w.share_return_settled_at,
                          'share_return_reference', w.share_return_reference,
                          'created_at', w.created_at, 'paid_at', w.paid_at)
                        order by w.created_at desc, w.id)
                   from public.wallet_purchases w
                  where w.special_advance_id = a.id), '[]'::jsonb))
             order by a.created_at desc, a.id)
        from adv a
        join pl on pl.id = a.place_id), '[]'::jsonb));
$function$;
revoke all on function public.special_advances_list(uuid, boolean) from public, anon, authenticated;
grant execute on function public.special_advances_list(uuid, boolean) to service_role;
comment on function public.special_advances_list(uuid, boolean) is
  'MESITA-7718 (operator): the advances of one place, or of every place when p_place_id is null, in one Stripe mode, newest first. Answers { ok, livemode, flag_on, collect_special_share, config, places, advances }. places: one row per place with its live special limit, what uses it (linked_owed_cents, in_flight_cents, open_face_cents), max_face_cents (the largest face a new advance may have by the special limit), stop (why it sells none now, or null) and selling (stop is null and both switches on), and the place''s open share_owed_cents and share_return_owed_cents. advances: each with its amounts, remaining_face_cents, over_face_cents (a late payment past the face), status, selling, special_small_left, special_big_left, paid_reference and its purchases, each with share_owed and share_return_owed. Admin only: it carries the references. Called by admin-special-advances-list. Service role only.';

create or replace function public.special_share_return_settle(p_purchase_id uuid, p_reference text, p_admin uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_reference text := nullif(btrim(coalesce(p_reference, '')), '');
  v public.wallet_purchases;
  v_owed bigint;
begin
  if p_purchase_id is null or p_admin is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_reference is null or length(v_reference) > 200 then
    return jsonb_build_object('ok', false, 'code', 'reference_required');
  end if;
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.special_advance_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_special');
  end if;
  v_owed := coalesce(v.share_return_owed_cents, 0);
  if v_owed <= 0 then
    return jsonb_build_object('ok', false, 'code', 'nothing_owed');
  end if;
  update public.wallet_purchases
     set share_return_settled_cents = share_return_settled_cents + v_owed,
         share_return_owed_cents = 0,
         share_return_settled_at = now(),
         share_return_reference = v_reference,
         updated_at = now()
   where id = v.id;
  -- The audit row names the purchase and the amount, never the reference.
  insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
  values ('update', 'succeeded', v.place_id, (select x.id from auth.users x where x.id = p_admin), 'admin-special-share-settle',
    jsonb_build_object('purchase_id', v.id, 'special_advance_id', v.special_advance_id, 'action', 'settle',
                       'settled_cents', v_owed, 'currency', v.currency, 'livemode', v.livemode));
  return jsonb_build_object('ok', true, 'purchase_id', v.id, 'place_id', v.place_id, 'settled_cents', v_owed,
                            'share_return_owed_cents', 0);
end;
$function$;
revoke all on function public.special_share_return_settle(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.special_share_return_settle(uuid, text, uuid) to service_role;
comment on function public.special_share_return_settle(uuid, text, uuid) is
  'MESITA-7718 (operator): records that Mesita returned to the place, by hand, the share it owed back on a refunded or disputed Special purchase: share_return_owed_cents goes to 0, the amount to share_return_settled_cents, with the time and p_reference. It moves no money. Codes: bad_request, reference_required, not_found, not_special, nothing_owed. Writes an audit row without the reference. Called by admin-special-share-settle. Service role only.';

create or replace function public.special_fee_refunded_apply(p_purchase_id uuid, p_event_id text, p_fee_refunded_cents bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_event text := nullif(btrim(coalesce(p_event_id, '')), '');
  v public.wallet_purchases;
  v_owed bigint;
  v_after bigint;
  v_new integer;
  v_applied bigint;
begin
  if p_purchase_id is null or v_event is null or length(v_event) > 255
     or p_fee_refunded_cents is null or p_fee_refunded_cents < 0 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into v from public.wallet_purchases where id = p_purchase_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v.special_advance_id is null then
    return jsonb_build_object('ok', true, 'outcome', 'not_special', 'replay', false, 'applied_cents', 0);
  end if;
  v_owed := coalesce(v.share_return_owed_cents, 0);
  -- The same Stripe event again: nothing is written.
  if exists (select 1 from public.special_share_events e where e.event_id = v_event) then
    return jsonb_build_object('ok', true, 'outcome', 'replayed', 'replay', true, 'applied_cents', 0,
                              'share_return_owed_cents', v_owed, 'fee_refunded_cents', v.fee_refunded_cents);
  end if;
  -- What Stripe returned of the share is Stripe's to say (the rule of
  -- wallet_fee_returned): cumulative, only up, never past the share, and only
  -- on a charge that carried it. wallet_fee_returned may have written the
  -- same number a moment ago (the receiver calls both): then nothing moves
  -- here, and what is owed back is restated all the same.
  v_new := case when v.fee_collected = 'application_fee'
                then least(greatest(v.fee_refunded_cents::bigint, p_fee_refunded_cents), v.application_fee_cents::bigint)::integer
                else v.fee_refunded_cents end;
  if v_new <> v.fee_refunded_cents then
    update public.wallet_purchases set fee_refunded_cents = v_new, updated_at = now() where id = v.id;
  end if;
  -- What is owed back is a restatement, never a subtraction: the share of
  -- the credit gone, less everything Stripe returned, less what was settled.
  perform internal.special_share_restate(v.id);
  select coalesce(w.share_return_owed_cents, 0) into v_after from public.wallet_purchases w where w.id = v.id;
  v_applied := greatest(v_owed - v_after, 0);
  insert into public.special_share_events (event_id, purchase_id, fee_refunded_cents, applied_cents)
  values (v_event, v.id, p_fee_refunded_cents, v_applied);
  return jsonb_build_object('ok', true, 'outcome', 'applied', 'replay', false, 'applied_cents', v_applied,
                            'share_return_owed_cents', v_after, 'fee_refunded_cents', v_new);
end;
$function$;
revoke all on function public.special_fee_refunded_apply(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.special_fee_refunded_apply(uuid, text, bigint) to service_role;
comment on function public.special_fee_refunded_apply(uuid, text, bigint) is
  'MESITA-7718: one application_fee.refunded event on a Special purchase. p_fee_refunded_cents is what Stripe states came back of the share so far (cumulative, the ApplicationFee''s amount_refunded). Records it in fee_refunded_cents (only up, never past the share, only on a charge that carried it; wallet_fee_returned may already have) and restates share_return_owed_cents (internal.special_share_restate), so the answer is the same whichever of the two wrote the number first; applied_cents is what this call cleared, never more than was owed. Handled once per event id (special_share_events): a replay answers ok with replay true and writes nothing. Answers { ok, outcome: applied | replayed | not_special, replay, applied_cents, share_return_owed_cents, fee_refunded_cents }; codes bad_request and not_found (the caller answers 200 and logs). Called by the Stripe webhook through applySpecialFeeRefunded. Service role only.';
