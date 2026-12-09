-- MESITA-6460 — The Stripe catalog (pricing plan step 1). Admin › Pricing's
-- save makes a Stripe Price for each platform price it saves
-- (_shared/pricing/stripe-catalog.ts: Products "Mesita Standard", "Mesita
-- Premier Pro", "Mesita Premier Max", ensured by fixed id; Prices by
-- lookup_key) and stores the Price id here, one row per price key and Stripe
-- mode, so the next Checkout charges exactly the saved price. A Checkout
-- whose saved price has no row here, or a row for another amount, refuses
-- with 503 not_configured.
--
-- Safe on live data: a new empty table. Idempotent.
--
-- Rollback: drop table public.platform_stripe_prices;

create table if not exists public.platform_stripe_prices (
  price_key         text not null check (price_key in ('place_create_cents', 'premier_pro_cents', 'premier_max_cents')),
  livemode          boolean not null,
  stripe_product_id text not null check (stripe_product_id <> ''),
  stripe_price_id   text not null check (stripe_price_id like 'price\_%'),
  unit_amount_cents bigint not null check (unit_amount_cents between 50 and 99999999),
  currency          text not null default 'usd' check (currency = 'usd'),
  updated_at        timestamptz not null default now(),
  updated_by        text,
  primary key (price_key, livemode)
);

alter table public.platform_stripe_prices enable row level security;
revoke all on table public.platform_stripe_prices from public, anon, authenticated;
grant all on table public.platform_stripe_prices to service_role;

comment on table public.platform_stripe_prices is
  'MESITA-6460: the Stripe Price each platform price charges, per Stripe mode (livemode). Written only by admin-pricing-save after Stripe made the Price; read by every Checkout that charges a platform price, which refuses (503 not_configured) when the row is missing or its unit_amount_cents is not the saved price. RLS on, no policy: Edge Functions only.';
