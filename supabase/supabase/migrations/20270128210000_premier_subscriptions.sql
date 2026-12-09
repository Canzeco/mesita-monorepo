-- MESITA-6461 (pricing plan step 2, part 1 of 5): Premier becomes a Stripe
-- subscription. This file is schema only: the table, its two one-per-place
-- indexes, the cron's index and premier_active(place_id). Nothing writes the
-- table yet; the checkout doors (C7), the webhook handlers (C8), the merge
-- into place_premier_recompute (C9) and admin-premier-ops (C10) follow.
--
-- One row per Premier subscription of a place (or a reservation for one):
--   place_id                    the place; restrict, money outlives nothing
--   payer_id                    the guest who pays; history (a close is soft)
--   tier                        1 = Pro, 2 = Max (as places.premier_tier)
--   status                      see below
--   stripe_subscription_id      Stripe's sub_…, once Checkout completes
--   stripe_checkout_session_id  the cs_… that opened it
--   flow_id                     the funnel flow (funnel_events.flow_id)
--   expires_at                  a reservation's Checkout expiry
--   starts_at                   when the paid period starts (scheduled rows)
--   current_period_end          the end of the paid year (the cron reads it)
--   cancel_at_period_end        renewal off
--
-- Statuses:
--   reservation  pending_checkout, pending_scheduled
--   live         active, past_due
--   future       scheduled
--   terminal     canceled, refunded_duplicate
--   unknown      the Stripe call timed out; counted as active until reconciled
--
-- "Active" = pending_checkout, unknown, active, past_due: one such row per
-- place (premier_subscriptions_one_active). pending_scheduled has its own
-- one-per-place index and is not active; scheduled is in neither index.
-- premier_active(place_id) is the one reader of "is Premier on": nothing
-- else decides it.
--
-- EF-only (RLS on, no policy, client roles hold nothing): clients call Edge
-- Functions. Rollback: drop the function and the table (no row is written
-- until C7 ships).

create table public.premier_subscriptions (
  id                         uuid primary key default gen_random_uuid(),
  place_id                   uuid not null references public.places (id) on delete restrict,
  payer_id                   uuid references public.consumers (id) on delete set null,
  tier                       smallint not null check (tier in (1, 2)),
  status                     text not null check (status in (
                               'pending_checkout', 'pending_scheduled',
                               'active', 'past_due',
                               'scheduled',
                               'canceled', 'refunded_duplicate',
                               'unknown')),
  stripe_subscription_id     text unique,
  stripe_checkout_session_id text unique,
  flow_id                    uuid,
  expires_at                 timestamptz,
  starts_at                  timestamptz,
  current_period_end         timestamptz,
  cancel_at_period_end       boolean not null default false,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now()
);

comment on table public.premier_subscriptions is
  'Premier as a Stripe subscription (MESITA-6461): one row per subscription or reservation of a place. One active row (pending_checkout, unknown, active, past_due) per place; one pending_scheduled per place. premier_active(place_id) is the only reader of "is Premier on". EF-only (service_role).';

create unique index premier_subscriptions_one_active
  on public.premier_subscriptions (place_id)
  where status in ('pending_checkout', 'unknown', 'active', 'past_due');

create unique index premier_subscriptions_one_pending_scheduled
  on public.premier_subscriptions (place_id)
  where status = 'pending_scheduled';

-- The daily renewal and settle crons read by status and period end.
create index premier_subscriptions_status_period_end_idx
  on public.premier_subscriptions (status, current_period_end);

create index premier_subscriptions_payer_id_idx
  on public.premier_subscriptions (payer_id);

create trigger premier_subscriptions_set_updated_at
  before update on public.premier_subscriptions
  for each row execute function internal.set_updated_at();

alter table public.premier_subscriptions enable row level security;
revoke all on table public.premier_subscriptions from public, anon, authenticated;
grant all on table public.premier_subscriptions to service_role;

-- Is Premier on for this place? True while one row is active (the same
-- statuses as premier_subscriptions_one_active). The one reader.
create or replace function public.premier_active(p_place_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog, public, pg_temp
as $function$
  select exists (
    select 1
      from public.premier_subscriptions s
     where s.place_id = p_place_id
       and s.status in ('pending_checkout', 'unknown', 'active', 'past_due')
  );
$function$;

comment on function public.premier_active(uuid) is
  'MESITA-6461: true while the place has an active Premier subscription row (pending_checkout, unknown, active, past_due). Every reader of "is Premier on" calls this.';

revoke all on function public.premier_active(uuid) from public, anon, authenticated;
grant execute on function public.premier_active(uuid) to service_role;
