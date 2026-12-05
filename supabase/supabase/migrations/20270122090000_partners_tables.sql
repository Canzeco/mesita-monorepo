-- MESITA-5685 (Genesis I1, I2, I3, point 20): the Partners program has its
-- tables. A partner shares one code; a place that pays Mesita with it gets a
-- discount and the partner earns a commission on what was paid.
--
-- Before: nothing. share_codes is sign-up attribution with no money and is
-- not reused; premier_codes was dropped (20261103230000).
--
-- Three new tables, all EF-only (RLS on, no policy, nothing for a client
-- role; the server reads them with the service role):
--   partners             one row per guest account that joined the program
--   partner_codes        the codes; one live code per partner, a code string
--                        is one row forever
--   partner_commissions  one row per purchase that used a code: what was
--                        paid, what the partner earns, the Stripe charge and
--                        transfer, and where the commission stands
--
-- No percentage lives here (10% off and 30% are the checkout's and the
-- config's), nothing about tax is computed, and no function writes these
-- tables yet: the checkout, the partners console and the admin console bring
-- their own (MESITA-5716, MESITA-5722, MESITA-5726).
--
-- Additive and idempotent: new tables only; nothing existing is touched.

create extension if not exists btree_gist with schema extensions;

-- ── partners ───────────────────────────────────────────────────────────────

create table if not exists public.partners (
  id uuid primary key default gen_random_uuid(),
  -- A partner is a guest account. Null only after that account was deleted:
  -- the row stays because its commissions are accounting records.
  consumer_id uuid unique references public.consumers (id) on delete set null,
  stripe_account_id text unique,
  stripe_livemode boolean not null default false,
  payouts_ready boolean not null default false,
  created_at timestamptz not null default now(),
  deactivated_at timestamptz
);

alter table public.partners enable row level security;
revoke all on table public.partners from public, anon, authenticated;
grant all on table public.partners to service_role;

comment on table public.partners is
  'MESITA-5685 Partners program: one row per guest account that joined. EF-only.';
comment on column public.partners.consumer_id is
  'The guest account; unique, so a guest is one partner. Null only after the account was deleted: the row stays for its commissions.';
comment on column public.partners.stripe_account_id is
  'The partner''s Stripe connected account (acct_...) that receives the commission transfers; null until onboarding starts.';
comment on column public.partners.stripe_livemode is
  'Whether stripe_account_id is a live-mode account.';
comment on column public.partners.payouts_ready is
  'Stripe says this account can receive transfers and pay out. Written from Stripe''s account state, never by hand.';
comment on column public.partners.deactivated_at is
  'Set when the partner left or was removed from the program; null while they are in it.';

-- ── partner_codes ──────────────────────────────────────────────────────────

create table if not exists public.partner_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{4,15}$'),
  partner_id uuid not null references public.partners (id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  renewed_at timestamptz,
  deactivated_at timestamptz,
  deactivated_by text,
  constraint partner_codes_expires_after_created_chk check (expires_at > created_at),
  constraint partner_codes_deactivated_after_created_chk check (deactivated_at is null or deactivated_at >= created_at),
  constraint partner_codes_deactivated_by_chk check (deactivated_by is null or deactivated_at is not null),
  -- A commission names its partner and its code together (the composite
  -- foreign key on partner_commissions points here).
  constraint partner_codes_partner_code_key unique (partner_id, code),
  -- One live code per partner. A code is live from created_at until it is
  -- deactivated or it expires, whichever comes first; no two codes of one
  -- partner may be live at the same moment. An index predicate cannot read
  -- the clock, so "not ended" is said as a time range instead of a partial
  -- unique index: the same refusal, and an expired code needs no sweep
  -- before the next one is accepted.
  constraint partner_codes_one_live_per_partner
    exclude using gist (partner_id with =, tstzrange(created_at, least(expires_at, deactivated_at)) with &&)
);

alter table public.partner_codes enable row level security;
revoke all on table public.partner_codes from public, anon, authenticated;
grant all on table public.partner_codes to service_role;

comment on table public.partner_codes is
  'MESITA-5685 Partner codes. One live code per partner (partner_codes_one_live_per_partner). code is unique across Mesita for ever: a code string is one row, so another partner can never take it, ended or not. Codes live here, outside Stripe. EF-only.';
comment on column public.partner_codes.code is
  '4 to 15 capital letters and digits, stored converted; input in any case is converted before it gets here.';
comment on column public.partner_codes.expires_at is
  'When the code stops working unless it is renewed. Set by the writer (12 months by default); a renewal moves it forward on the same row.';
comment on column public.partner_codes.renewed_at is
  'The last time expires_at was moved forward; null if never.';
comment on column public.partner_codes.deactivated_at is
  'Set when the code was turned off before it expired; the checkout refuses it from then on.';
comment on column public.partner_codes.deactivated_by is
  'Who turned it off: admin or partner. Only set together with deactivated_at.';

-- ── partner_commissions ────────────────────────────────────────────────────

create table if not exists public.partner_commissions (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null,
  code text not null,
  purchase_kind text not null check (purchase_kind in ('place_create', 'premier')),
  -- The purchase's row id in its own table (purchase_kind says which); no
  -- foreign key, since it points at more than one table.
  purchase_id uuid not null,
  amount_paid_cents integer not null check (amount_paid_cents >= 0),
  commission_cents integer not null check (commission_cents >= 0),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  livemode boolean not null default false,
  stripe_charge_id text,
  stripe_transfer_id text unique,
  status text not null default 'pending'
    check (status in ('pending', 'transferred', 'reversed', 'owed_back', 'void')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  transferred_at timestamptz,
  reversed_at timestamptz,
  constraint partner_commissions_one_per_purchase unique (purchase_kind, purchase_id),
  constraint partner_commissions_not_more_than_paid_chk check (commission_cents <= amount_paid_cents),
  constraint partner_commissions_transferred_has_transfer_chk
    check (status <> 'transferred' or stripe_transfer_id is not null),
  constraint partner_commissions_partner_code_fkey
    foreign key (partner_id, code) references public.partner_codes (partner_id, code) on delete restrict
);

create index if not exists partner_commissions_partner_idx
  on public.partner_commissions (partner_id, created_at desc);
create index if not exists partner_commissions_charge_idx
  on public.partner_commissions (stripe_charge_id) where stripe_charge_id is not null;

alter table public.partner_commissions enable row level security;
revoke all on table public.partner_commissions from public, anon, authenticated;
grant all on table public.partner_commissions to service_role;

comment on table public.partner_commissions is
  'MESITA-5685 One row per purchase that used a partner code (partner_commissions_one_per_purchase): the purchase, the code, the amount paid, the commission, the Stripe charge and transfer, and the status. The accounting record of the Partners program; nothing about tax is computed. EF-only.';
comment on column public.partner_commissions.purchase_kind is
  'What was bought: place_create (creating a place profile) or premier (a Premier plan, upgrade or renewal).';
comment on column public.partner_commissions.amount_paid_cents is
  'What the payer was actually charged, after the code''s discount, in minor units of currency.';
comment on column public.partner_commissions.commission_cents is
  'What the partner earns on this purchase, in minor units of currency; never more than amount_paid_cents.';
comment on column public.partner_commissions.stripe_charge_id is
  'The charge on Mesita''s Stripe account that paid the purchase; the transfer is linked to it.';
comment on column public.partner_commissions.stripe_transfer_id is
  'The Stripe transfer that paid the commission to the partner''s account; one transfer per commission.';
comment on column public.partner_commissions.status is
  'pending = recorded, not transferred yet; transferred = the transfer was made; reversed = the transfer was reversed after a dispute or refund; owed_back = it could not be reversed and is deducted from the partner''s next commissions; void = no commission is due.';
