-- MESITA-7129: one way to pay a person. A Refund (a Commerce account that was
-- ended) and a referral commission are both Mesita sending money to a guest's
-- bank account, so both use these tables. Stripe Global Payouts moves the
-- money. Ships dark behind the `global_payouts` flag (feature_flags, off).
--
--   payout_config  one row per Stripe mode: the Stripe financial account each
--                  kind of payout leaves from, and how many days to wait after
--                  a person changes their bank account. Every value is null
--                  until Pato sets it; a null account sends nothing.
--   payees         one row per guest and Stripe mode: Stripe's id for them,
--                  whether Stripe can pay them, and when their bank account
--                  last changed. Never a CLABE or any other bank detail: the
--                  person types those on Stripe's own form.
--   payouts        one row per payout, written before Stripe is asked to send.
--   payout_open    the only writer of a new payout. The payee's row is its
--                  lock, so two taps (or two admins) at once open one payout,
--                  and a thing already being paid is never paid again.
--
-- A later step that pays something (MESITA-7132, MESITA-7133) writes its own
-- SQL function with payout_open's arguments: it checks its rows, calls
-- payout_open, and stores payout_id, all in one transaction.
--
-- EF-only: RLS on, no policy, client roles hold nothing. Additive.
--
-- Rollback: drop function public.payout_open; drop tables public.payouts,
--           public.payees, public.payout_config; delete the payout_config row
--           from public.admin_reset_preserve.

-- ── 1. Configuration ───────────────────────────────────────────────────────

create table public.payout_config (
  livemode boolean primary key,
  refund_account text check (refund_account ~ '^fa_[A-Za-z0-9_]{1,250}$'),
  referral_account text check (referral_account ~ '^fa_[A-Za-z0-9_]{1,250}$'),
  bank_change_wait_days integer check (bank_change_wait_days > 0),
  updated_at timestamptz not null default now(),
  -- Refunds money is kept apart from Mesita's own money.
  constraint payout_config_accounts_apart check (refund_account <> referral_account)
);
alter table public.payout_config enable row level security;
revoke all on table public.payout_config from public, anon, authenticated;
grant select, update on table public.payout_config to service_role;
insert into public.payout_config (livemode) values (false), (true);

comment on table public.payout_config is
  'MESITA-7129: where payouts leave from, one row per Stripe mode. Configuration, set by a migration. EF-only.';
comment on column public.payout_config.refund_account is
  'The Stripe financial account (fa_...) that holds only Refunds money. Null: no Refund can be sent.';
comment on column public.payout_config.referral_account is
  'The Stripe financial account (fa_...) that holds Mesita''s own money, for commissions. Null: no commission can be sent.';
comment on column public.payout_config.bank_change_wait_days is
  'Days to wait before paying a bank account that replaced another. Null: no wait. Pato has not set the number.';

insert into public.admin_reset_preserve (table_name, reason) values
  ('payout_config', 'MESITA-7129: the financial accounts payouts leave from and the wait after a bank change are configuration, not operational data.')
on conflict (table_name) do nothing;

-- ── 2. The person ──────────────────────────────────────────────────────────

create table public.payees (
  id uuid primary key default gen_random_uuid(),
  -- Restrict: a guest with a payee row is closed, never deleted
  -- (delete-history-free.ts HISTORY).
  consumer_id uuid not null references public.consumers (id) on delete restrict,
  livemode boolean not null,
  stripe_recipient_id text unique check (stripe_recipient_id ~ '^acct_[A-Za-z0-9_]{1,250}$'),
  stripe_payout_method_id text check (length(stripe_payout_method_id) between 1 and 255),
  ready boolean not null default false,
  bank_changed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payees_one_per_guest unique (consumer_id, livemode),
  -- payouts points here, so a payout and its payee are always one mode.
  constraint payees_id_livemode_key unique (id, livemode),
  constraint payees_ready_shape check (not ready or (stripe_recipient_id is not null and stripe_payout_method_id is not null))
);
alter table public.payees enable row level security;
revoke all on table public.payees from public, anon, authenticated;
grant select, insert, update on table public.payees to service_role;

comment on table public.payees is
  'MESITA-7129: a guest Mesita can pay, one row per guest and Stripe mode, shared by Refunds and Referrals. Holds Stripe''s ids only, never a bank detail. EF-only.';
comment on column public.payees.stripe_recipient_id is
  'Stripe''s id for the person (acct_...). Null until they first open the bank form.';
comment on column public.payees.stripe_payout_method_id is
  'Stripe''s id for the bank account in use, the last one Stripe could pay. An id, not a bank detail. A different id is how a change is noticed.';
comment on column public.payees.ready is
  'Stripe can pay this person now. Written from what Stripe says, never by hand.';
comment on column public.payees.bank_changed_at is
  'When one bank account replaced another. Null while the first one stands.';

-- ── 3. The payouts ─────────────────────────────────────────────────────────

create table public.payouts (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  payee_id uuid not null,
  livemode boolean not null,
  kind text not null check (kind in ('refund', 'referral')),
  pays uuid[] not null check (cardinality(pays) > 0 and array_position(pays, null) is null),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  financial_account text not null,
  stripe_payout_method_id text not null,
  stripe_payout_id text unique check (length(stripe_payout_id) between 1 and 255),
  status text not null default 'sending'
    check (status in ('sending', 'posted', 'needs_bank', 'needs_staff', 'canceled')),
  failure_code text check (length(failure_code) <= 64),
  failure_detail text check (length(failure_detail) <= 500),
  -- The admin's account id, a plain uuid on purpose: the record outlives it.
  pressed_by uuid not null,
  version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  posted_at timestamptz,
  returned_at timestamptz,
  constraint payouts_payee_fkey foreign key (payee_id, livemode)
    references public.payees (id, livemode) on delete restrict,
  -- Paid means Stripe posted it and the bank kept it: posted_at goes back to
  -- null the moment a payout is returned.
  constraint payouts_posted_shape check ((status = 'posted') = (posted_at is not null)),
  constraint payouts_posted_has_stripe_id check (status <> 'posted' or stripe_payout_id is not null)
);
create index payouts_payee_idx on public.payouts (payee_id, created_at desc);
alter table public.payouts enable row level security;
revoke all on table public.payouts from public, anon, authenticated;
grant select, insert, update on table public.payouts to service_role;

comment on table public.payouts is
  'MESITA-7129: one row per payout Mesita sends a person, written by payout_open before Stripe is asked, then kept from what Stripe says (_shared/payouts/payout.ts). EF-only.';
comment on column public.payouts.request_id is
  'One press of Pay. The same id again answers the same payout.';
comment on column public.payouts.pays is
  'The ids of what this pays: one Refund, or one or more commissions. An id is in at most one payout that is not canceled.';
comment on column public.payouts.stripe_payout_id is
  'Stripe''s PayoutIntent. Null: Stripe has not confirmed it made one.';
comment on column public.payouts.status is
  'sending: with Stripe. posted: paid. needs_bank: failed or returned, and the person must fix their bank account. needs_staff: failed or returned for a reason only Mesita can fix. canceled: nothing was sent, what it paid can be paid again.';
comment on column public.payouts.version is
  'Goes up by one on every write from Stripe, so an older answer never overwrites a newer one.';
comment on column public.payouts.returned_at is
  'When a payout that had posted came back from the bank.';

-- ── 4. Opening a payout ────────────────────────────────────────────────────

-- Answers one of:
--   {"result": "opened", "payout": {...}}   a new row, for the caller to send
--   {"result": "joined", "payout": {...}}   this request_id opened it before
--   {"result": "taken",  "payout": {...}}   another payout, not canceled,
--                                           already pays one of p_pays
--   {"code": "not_available" | "not_set_up" | "needs_bank" | "bank_changed" |
--            "request_reused"}              nothing was written
create or replace function public.payout_open(
  p_request_id uuid,
  p_consumer_id uuid,
  p_livemode boolean,
  p_kind text,
  p_pays uuid[],
  p_amount_cents integer,
  p_currency text,
  p_pressed_by uuid
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_payee public.payees;
  v_config public.payout_config;
  v_payout public.payouts;
  v_pays uuid[];
  v_account text;
begin
  if not coalesce((select (c.feature_flags -> 'global_payouts') = 'true'::jsonb from public.app_config c where c.id = 1), false) then
    return jsonb_build_object('code', 'not_available');
  end if;
  select array_agg(distinct x order by x) into v_pays from unnest(p_pays) x;

  -- The lock: everything this person is paid goes through their one row.
  select * into v_payee from public.payees
   where consumer_id = p_consumer_id and livemode = p_livemode
     for update;
  if not found then
    return jsonb_build_object('code', 'needs_bank');
  end if;

  select * into v_payout from public.payouts where request_id = p_request_id;
  if found then
    if v_payout.payee_id <> v_payee.id or v_payout.kind <> p_kind or v_payout.pays <> v_pays
       or v_payout.amount_cents <> p_amount_cents or v_payout.currency <> p_currency then
      return jsonb_build_object('code', 'request_reused');
    end if;
    return jsonb_build_object('result', 'joined', 'payout', to_jsonb(v_payout));
  end if;

  select * into v_payout from public.payouts
   where payee_id = v_payee.id and kind = p_kind and status <> 'canceled' and pays && v_pays
   order by created_at desc limit 1;
  if found then
    return jsonb_build_object('result', 'taken', 'payout', to_jsonb(v_payout));
  end if;

  select * into v_config from public.payout_config where livemode = p_livemode;
  v_account := case p_kind when 'refund' then v_config.refund_account when 'referral' then v_config.referral_account end;
  if v_account is null then
    return jsonb_build_object('code', 'not_set_up');
  end if;
  if not v_payee.ready then
    return jsonb_build_object('code', 'needs_bank');
  end if;
  if v_payee.bank_changed_at + make_interval(days => v_config.bank_change_wait_days) > now() then
    return jsonb_build_object('code', 'bank_changed',
      'payable_at', v_payee.bank_changed_at + make_interval(days => v_config.bank_change_wait_days));
  end if;

  insert into public.payouts (request_id, payee_id, livemode, kind, pays, amount_cents, currency,
                              financial_account, stripe_payout_method_id, pressed_by)
  values (p_request_id, v_payee.id, p_livemode, p_kind, v_pays, p_amount_cents, p_currency,
          v_account, v_payee.stripe_payout_method_id, p_pressed_by)
  returning * into v_payout;
  return jsonb_build_object('result', 'opened', 'payout', to_jsonb(v_payout));
end;
$function$;

revoke all on function public.payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid) from public, anon, authenticated;
grant execute on function public.payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid) to service_role;
comment on function public.payout_open(uuid, uuid, boolean, text, uuid[], integer, text, uuid) is
  'MESITA-7129: opens one payout for a person, or answers the one already open. Refuses while the flag is off, the financial account is not set, Stripe cannot pay them, or their bank account changed too recently. Sends nothing.';

-- ── 5. The events ──────────────────────────────────────────────────────────

comment on table public.stripe_platform_events is
  'MESITA-5672: every Stripe event on Mesita''s own account that webhook-stripe-platform-event or webhook-stripe-payout-event (MESITA-7129) accepted, by Stripe''s event id; inserted before processing, so a duplicate id is a replay and is ignored. EF-only.';
