-- MESITA-7478: Premier bought in Mesita Business is a yearly Stripe
-- subscription on Mesita's own account (Pato, 2026-12-19); bought in the
-- guest app it stays a one-time year. This table mirrors one subscription
-- per row. It grants nothing by itself: every paid invoice adds a year to
-- place_manual_premier through premier_add_days (request id
-- `subscription-invoice:<invoice id>`), so places.premier_tier keeps its one
-- writer and its one source, the paid days.
--
--   place_id                    the place; restrict, money outlives nothing
--   consumer_id                 the owner whose card pays; history (a close is soft)
--   status                      open     a Checkout is open, nothing paid
--                               active   Stripe is collecting (trialing or active)
--                               past_due a renewal failed; Stripe is retrying
--                               ended    Stripe ended it
--                               expired  the Checkout was never paid
--   amount_cents                the yearly price it was opened at
--   current_period_end          the next charge, or the end when it will not renew
--   cancel_at_period_end        renewal off
--   stop_reason                 who turned renewal off: owner, owner_changed
--                               (the payer no longer owns the place), place_off
--                               (the place is Disabled or archived)
--   invoice_url                 Stripe's page to pay the failed invoice
--   last_invoice_id             the newest paid invoice whose year was added
--   refusal_code                a paid invoice whose year the place refused
--                               (premier_add_days' code); Pato refunds it in Stripe
--
-- One live row (open, active, past_due) per place and Stripe mode.
-- EF-only: RLS on, no policy, client roles hold nothing. The one writer is
-- _shared/premier/premier-subscription.ts.
-- Rollback: drop the table (no other object reads it).

create table public.premier_subscriptions (
  id                         uuid primary key default gen_random_uuid(),
  place_id                   uuid not null references public.places (id) on delete restrict,
  consumer_id                uuid references public.consumers (id) on delete set null,
  status                     text not null default 'open'
                               check (status in ('open', 'active', 'past_due', 'ended', 'expired')),
  livemode                   boolean not null,
  amount_cents               integer not null check (amount_cents > 0),
  currency                   text not null default 'usd' check (currency = 'usd'),
  stripe_checkout_session_id text unique,
  stripe_subscription_id     text unique,
  current_period_end         timestamptz,
  cancel_at_period_end       boolean not null default false,
  stop_reason                text check (stop_reason in ('owner', 'owner_changed', 'place_off')),
  invoice_url                text,
  last_invoice_id            text,
  refusal_code               text,
  synced_at                  timestamptz,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now()
);

comment on table public.premier_subscriptions is
  'MESITA-7478: a Premier subscription bought in Mesita Business, one row per Stripe subscription on Mesita''s own account. It grants nothing by itself: each paid invoice adds a year to place_manual_premier. One live row (open, active, past_due) per place and mode. EF-only (service_role).';

create unique index premier_subscriptions_one_live
  on public.premier_subscriptions (place_id, livemode)
  where status in ('open', 'active', 'past_due');

-- cron-premier-sync reads the live rows, oldest read first.
create index premier_subscriptions_status_synced_idx
  on public.premier_subscriptions (status, synced_at);

create index premier_subscriptions_consumer_id_idx
  on public.premier_subscriptions (consumer_id);

create trigger premier_subscriptions_set_updated_at
  before update on public.premier_subscriptions
  for each row execute function internal.set_updated_at();

alter table public.premier_subscriptions enable row level security;
revoke all on table public.premier_subscriptions from public, anon, authenticated;
grant all on table public.premier_subscriptions to service_role;
