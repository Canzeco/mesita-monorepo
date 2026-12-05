-- MESITA-5960 (split from MESITA-5073) — one Story Reward, built dark.
--
-- A place sets a Story Reward: Off, MX$20, MX$50 or MX$100 (Off by default).
-- After a bill closes, the waiter ticks "Posted a Story" when the guest shows
-- a public Story that tags the place; the waiter is the check (no AI, no Meta
-- webhook). The check is real only when the guest cannot tick for themselves:
-- a scan token alone can be minted by the guest (their own QR, their own
-- bill), so the tick must come from the phone that sent this bill
-- (pay_bills.staff_key_hash) and the bill must carry a waiter's code
-- (pay_bills.waiter_code_id), which a guest does not hold. The guest gets that fixed credit at the place through the credit
-- ledger, landing 3 hours after the bill closed. One per guest per place per
-- day (the place's own day). No follower minimum. Nothing else earns it.
--
-- Everything sits behind the feature flag story_reward, which ships off: with
-- it off the tick function refuses not_available before it reads anything, so
-- nothing pays. Turning it on is Pato's (MESITA-5073).
--
-- This is a new design. It does not bring back the retired Stories tables or
-- story_reward_cents (MESITA-4648, MESITA-4771): the setting is
-- place_settings.post_reward_cents, the tick is a row of pay_bill_stories,
-- and the credit is a wallet_entries row of kind 'story' tied to the bill.
--
-- The credit is the place's debt like any other: the entry draws on the
-- place's credit lines through the existing link trigger, and the tick is
-- refused (no_room) when the lines cannot hold it, under the same place lock
-- the voucher buy reads the limit under (wallet_purchase_cap).
--
-- Additive and safe to run again: a nullable column, a new table, two
-- re-created CHECKs that only widen what wallet_entries accepts, and two new
-- functions. Rollback: drop pay_bill_story_reward(), internal.story_reward_on(),
-- pay_bill_stories and place_settings.post_reward_cents, then restore the two
-- wallet_entries CHECKs without 'story' (no row holds it while the flag is off).

do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
end $lock$;

-- ── The place's setting ─────────────────────────────────────────────────────

alter table public.place_settings
  add column if not exists post_reward_cents integer;

alter table public.place_settings
  drop constraint if exists place_settings_post_reward_cents_check;
alter table public.place_settings
  add constraint place_settings_post_reward_cents_check
  check (post_reward_cents is null or post_reward_cents in (2000, 5000, 10000));

comment on column public.place_settings.post_reward_cents is
  'MESITA-5960: the Story Reward, centavos of MXN: null (Off, the default), 2000, 5000 or 10000. Read only while the flag story_reward is on.';

-- ── The ledger accepts a story credit ───────────────────────────────────────
-- 'story': a positive credit tied to the bill it was earned on, no purchase,
-- payment or gift. Added NOT VALID, then validated, so the table is read
-- without holding writers out for the scan.

alter table public.wallet_entries drop constraint if exists wallet_entries_kind_chk;
alter table public.wallet_entries add constraint wallet_entries_kind_chk
  check (kind = any (array['prepay', 'voucher', 'bonus', 'cashback', 'spend', 'reversal', 'refund',
                           'gift_out', 'gift_in', 'gift_back', 'story'])) not valid;
alter table public.wallet_entries validate constraint wallet_entries_kind_chk;

alter table public.wallet_entries drop constraint if exists wallet_entries_kind_shape_chk;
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
    when 'story' then amount_cents > 0 and bill_id is not null and purchase_id is null and payment_id is null and gift_id is null
    else false
  end) not valid;
alter table public.wallet_entries validate constraint wallet_entries_kind_shape_chk;

-- ── The ticks ───────────────────────────────────────────────────────────────

create table if not exists public.pay_bill_stories (
  bill_id uuid primary key references public.pay_bills (id) on delete restrict,
  consumer_id uuid not null references public.consumers (id) on delete cascade,
  place_id uuid not null references public.places (id) on delete restrict,
  livemode boolean not null,
  currency text not null check (currency ~ '^[a-z]{3}$'),
  amount_cents integer not null check (amount_cents > 0),
  -- The place's calendar day the bill closed on: one reward per guest a day.
  day date not null,
  entry_id uuid not null references public.wallet_entries (id) on delete restrict,
  available_at timestamptz not null,
  created_at timestamptz not null default now()
);

create unique index if not exists pay_bill_stories_one_a_day
  on public.pay_bill_stories (consumer_id, place_id, livemode, day);
create index if not exists pay_bill_stories_place_idx
  on public.pay_bill_stories (place_id, created_at desc);

comment on table public.pay_bill_stories is
  'MESITA-5960: one row per Story Reward paid: the bill the waiter ticked "Posted a Story" on, and the wallet_entries story credit it wrote. One per guest per place per day (unique). Written only by pay_bill_story_reward(). EF-only.';

alter table public.pay_bill_stories enable row level security;
revoke all on table public.pay_bill_stories from public, anon, authenticated;
grant all on table public.pay_bill_stories to service_role;

-- ── The flag, as the database reads it ──────────────────────────────────────

create or replace function internal.story_reward_on()
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select coalesce(
    (select (c.feature_flags -> 'story_reward') = 'true'::jsonb
       from public.app_config c
      where c.id = 1),
    false);
$function$;

comment on function internal.story_reward_on() is
  'MESITA-5960: the feature flag story_reward as the database reads it, the rule of _shared/core/flags.ts (on only for the boolean true; a missing row or key is off).';

revoke all on function internal.story_reward_on() from public, anon, authenticated;

-- ── The waiter's tick ───────────────────────────────────────────────────────
-- service-bill-story calls it with the bill, the scan token's place and the
-- token's phone hash. Answers, in this order:
--   not_available   the flag is off (nothing is read)
--   gone            no such bill, or another place's
--   not_this_phone  the phone is not the one that sent this bill
--   { ok, outcome: 'already' }   this bill was rewarded before: the same answer
--   not_paid        the bill is not closed
--   code_needed     no waiter's code handled this bill
--   too_late        3 hours after the bill closed (the credit would land now)
--   reward_off      the place's Story Reward is Off, or Mesita holds its
--                   vouchers off (a closed place included)
--   currency_unsupported   the bill is not in MXN
--   already_today   this guest already earned it at this place this day
--   no_room         the place's credit lines cannot hold it
--   { ok, outcome: 'rewarded', amount_cents, available_at }
-- Under the guest's wallet lock, then the place's lock, the order pay_bill_pay
-- takes them: two ticks at once give one credit, and a voucher buy reading
-- the limit waits for it.

create or replace function public.pay_bill_story_reward(
  p_bill_id uuid,
  p_place_id uuid,
  p_key_hash text,
  p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  b public.pay_bills;
  s public.place_settings;
  r public.pay_bill_stories;
  v_tz text;
  v_day date;
  v_limit bigint;
  v_out bigint;
  v_entry uuid;
  v_at timestamptz;
begin
  if not internal.story_reward_on() then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;

  select * into b from public.pay_bills where id = p_bill_id;
  if not found or b.place_id is distinct from p_place_id then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;
  if p_key_hash is null or b.staff_key_hash is null or b.staff_key_hash <> p_key_hash then
    return jsonb_build_object('ok', false, 'code', 'not_this_phone');
  end if;

  perform public.wallet_lock(b.consumer_id, b.place_id);
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || b.place_id::text, 0));

  select * into r from public.pay_bill_stories where bill_id = b.id;
  if found then
    return jsonb_build_object('ok', true, 'outcome', 'already', 'amount_cents', r.amount_cents,
                              'available_at', r.available_at);
  end if;

  select * into b from public.pay_bills where id = p_bill_id for share;
  if b.status <> 'paid' or b.paid_at is null then
    return jsonb_build_object('ok', false, 'code', 'not_paid');
  end if;
  if b.waiter_code_id is null then
    return jsonb_build_object('ok', false, 'code', 'code_needed');
  end if;
  v_at := b.paid_at + interval '3 hours';
  if p_now >= v_at then
    return jsonb_build_object('ok', false, 'code', 'too_late');
  end if;

  select * into s from public.place_settings where place_id = b.place_id;
  if not found or s.post_reward_cents is null or s.admin_vouchers_off then
    return jsonb_build_object('ok', false, 'code', 'reward_off');
  end if;
  if lower(b.currency) <> 'mxn' then
    return jsonb_build_object('ok', false, 'code', 'currency_unsupported');
  end if;

  select coalesce(nullif(btrim(p.timezone), ''), 'America/Mexico_City') into v_tz
    from public.places p where p.id = b.place_id;
  begin
    v_day := (b.paid_at at time zone coalesce(v_tz, 'America/Mexico_City'))::date;
  exception when others then
    v_day := (b.paid_at at time zone 'America/Mexico_City')::date;
  end;
  if exists (select 1 from public.pay_bill_stories x
              where x.consumer_id = b.consumer_id and x.place_id = b.place_id
                and x.livemode = b.livemode and x.day = v_day) then
    return jsonb_build_object('ok', false, 'code', 'already_today');
  end if;

  v_limit := coalesce(public.place_credit_limit(b.place_id, b.livemode), 0);
  v_out := public.wallet_place_outstanding(b.place_id, b.currency, b.livemode);
  if v_limit - v_out < s.post_reward_cents then
    return jsonb_build_object('ok', false, 'code', 'no_room');
  end if;

  insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, bill_id, livemode, available_at)
  values (b.consumer_id, b.place_id, 'story', s.post_reward_cents, lower(b.currency), b.id, b.livemode, v_at)
  returning id into v_entry;

  insert into public.pay_bill_stories (bill_id, consumer_id, place_id, livemode, currency, amount_cents, day, entry_id, available_at, created_at)
  values (b.id, b.consumer_id, b.place_id, b.livemode, lower(b.currency), s.post_reward_cents, v_day, v_entry, v_at, p_now);

  raise log '[story-reward] %', jsonb_build_object('bill_id', b.id, 'place_id', b.place_id, 'amount_cents', s.post_reward_cents);
  return jsonb_build_object('ok', true, 'outcome', 'rewarded', 'amount_cents', s.post_reward_cents,
                            'available_at', v_at);
end
$function$;

comment on function public.pay_bill_story_reward(uuid, uuid, text, timestamptz) is
  'MESITA-5960: the waiter''s "Posted a Story" tick on a closed bill, from the phone that sent it (p_key_hash = staff_key_hash), on a bill a waiter''s code handled. Behind the flag story_reward. Writes one story credit (the place''s post_reward_cents, MXN) landing 3 hours after the bill closed, once per bill and once per guest per place per day, within the place''s credit lines. Service role only.';

revoke all on function public.pay_bill_story_reward(uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_story_reward(uuid, uuid, text, timestamptz) to service_role;
