-- MESITA-5180 — adding a new place costs US$1 (Pato, 2026-11-29: "it costs
-- one dollar to create or add new place"). A guest pays a Stripe Checkout
-- `payment` on Mesita's own account; the place is created only after Stripe
-- says paid, by consumer-web-get-place-create (Checkout's return) or by
-- supabase-cron-sync-place-creates (every 5 minutes). A create that cannot
-- happen after payment refunds in full.
--
--   place_creation_payments   one row per paid add, the one source of truth
--   place_create_ip_hits      paid-add starts per IP per hour (across accounts)
--   places.creation_payment_id  the row that paid for this place, so a retried
--                               create that finds its own place never refunds
--   place_create_open(...)    the conditional insert: one open row per
--                               (guest, place), at most 3 open rows per guest
--   place_create_ip_take(...) one upsert per start; false past the limit
--
-- Statuses: open → paid → creating → created | refund_pending → refunded;
-- open → expired; refund_pending → disputed; any → disputed (operator, SQL).
-- Every move is one conditional UPDATE in _shared/place-create-payment.ts.
-- EF-only: RLS on, no policy, nothing granted to anon or authenticated.

-- ── The ledger ───────────────────────────────────────────────────────────
create table public.place_creation_payments (
  id uuid primary key default gen_random_uuid(),
  consumer_id uuid not null references public.consumers (id) on delete restrict,
  google_place_id text not null check (length(google_place_id) between 1 and 512),
  -- The name the guest saw on the Add sheet, for the Checkout line and the
  -- return screen. Never trusted for the place itself (Google's is).
  name text check (name is null or length(name) <= 300),
  amount_cents integer not null check (amount_cents between 50 and 10000),
  currency text not null default 'usd' check (currency = 'usd'),
  livemode boolean not null,
  status text not null default 'open'
    check (status in ('open', 'paid', 'creating', 'created', 'refund_pending', 'refunded', 'expired', 'disputed')),
  checkout_session_id text,
  payment_intent_id text,
  stripe_charge_id text,
  stripe_refund_id text,
  -- When the Checkout stops taking payment (Stripe's expires_at).
  expires_at timestamptz,
  paid_at timestamptz,
  -- When the current create attempt started (paid → creating, or a re-claim).
  claimed_at timestamptz,
  create_attempts integer not null default 0 check (create_attempts >= 0),
  refund_attempts integer not null default 0 check (refund_attempts >= 0),
  -- create_failed · already_exists · verdict_failed
  refund_reason text,
  refunded_at timestamptz,
  -- The place made (created) or the one that already existed (already_exists).
  place_id uuid references public.places (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'created' or place_id is not null),
  check (status not in ('refund_pending', 'refunded') or refund_reason is not null),
  check (status <> 'refunded' or refunded_at is not null)
);

create unique index place_creation_payments_session_key
  on public.place_creation_payments (checkout_session_id) where checkout_session_id is not null;
create index place_creation_payments_consumer_status_idx
  on public.place_creation_payments (consumer_id, status);
create index place_creation_payments_status_claimed_idx
  on public.place_creation_payments (status, claimed_at);
-- One open Checkout per (guest, place): a second start reuses it.
create unique index place_creation_payments_one_open_key
  on public.place_creation_payments (consumer_id, google_place_id) where status = 'open';

alter table public.place_creation_payments enable row level security;
revoke all on table public.place_creation_payments from public, anon, authenticated;
grant all on table public.place_creation_payments to service_role;

comment on table public.place_creation_payments is
  'MESITA-5180: one Stripe Checkout per new place a guest pays to add (platform account, USD). open → paid → creating → created | refund_pending → refunded; open → expired; disputed by an operator. Written only by _shared/place-create-payment.ts. EF-only.';

-- ── Starts per IP per hour ───────────────────────────────────────────────
create table public.place_create_ip_hits (
  -- A keyed hash of the address (never the address in clear).
  ip text not null,
  hour timestamptz not null,
  count integer not null default 0 check (count >= 0),
  primary key (ip, hour)
);

alter table public.place_create_ip_hits enable row level security;
revoke all on table public.place_create_ip_hits from public, anon, authenticated;
grant all on table public.place_create_ip_hits to service_role;

comment on table public.place_create_ip_hits is
  'MESITA-5180: consumer-web-start-place-create starts per client address (keyed hash) per hour, across accounts; place_create_ip_take refuses past Creation''s limit. EF-only.';

-- ── The place a payment made ─────────────────────────────────────────────
alter table public.places
  add column if not exists creation_payment_id uuid references public.place_creation_payments (id) on delete set null;
create index if not exists places_creation_payment_id_idx
  on public.places (creation_payment_id) where creation_payment_id is not null;
comment on column public.places.creation_payment_id is
  'MESITA-5180: the place_creation_payments row whose create made this place; null for every other create.';

-- ── The conditional insert ───────────────────────────────────────────────
-- Answers { outcome: "inserted" | "reused" | "too_many", row }. The 3-open
-- rule is in the INSERT itself; the partial unique index turns a concurrent
-- second start for the same place into a reuse of the row that won.
create or replace function public.place_create_open(
  p_consumer_id uuid,
  p_google_place_id text,
  p_name text,
  p_amount_cents integer,
  p_livemode boolean,
  p_max_open integer default 3
)
 returns jsonb
 language plpgsql
 set search_path to 'public'
as $function$
declare
  v_row public.place_creation_payments;
begin
  insert into public.place_creation_payments (consumer_id, google_place_id, name, amount_cents, livemode)
  select p_consumer_id, p_google_place_id, nullif(left(coalesce(p_name, ''), 300), ''), p_amount_cents, p_livemode
   where (select count(*) from public.place_creation_payments
           where consumer_id = p_consumer_id and status = 'open') < p_max_open
  on conflict (consumer_id, google_place_id) where status = 'open' do nothing
  returning * into v_row;
  if v_row.id is not null then
    return jsonb_build_object('outcome', 'inserted', 'row', to_jsonb(v_row));
  end if;

  select * into v_row from public.place_creation_payments
   where consumer_id = p_consumer_id and google_place_id = p_google_place_id and status = 'open';
  if v_row.id is not null then
    return jsonb_build_object('outcome', 'reused', 'row', to_jsonb(v_row));
  end if;
  return jsonb_build_object('outcome', 'too_many');
end;
$function$;

revoke all on function public.place_create_open(uuid, text, text, integer, boolean, integer) from public, anon, authenticated;
grant execute on function public.place_create_open(uuid, text, text, integer, boolean, integer) to service_role;

-- ── One start from one address ───────────────────────────────────────────
create or replace function public.place_create_ip_take(p_ip text, p_limit integer)
 returns boolean
 language sql
 set search_path to 'public'
as $function$
  insert into public.place_create_ip_hits as h (ip, hour, count)
  values (p_ip, date_trunc('hour', now()), 1)
  on conflict (ip, hour) do update set count = h.count + 1
  returning count <= p_limit;
$function$;

revoke all on function public.place_create_ip_take(text, integer) from public, anon, authenticated;
grant execute on function public.place_create_ip_take(text, integer) to service_role;

-- ── Creation's three settings, seeded OFF on the live row ────────────────
-- The code default is on; Pato turns it on in Admin › Configurations ›
-- Creation after a live test-mode Checkout passes. Keys already set win.
update public.app_config
   set enrichment_config = jsonb_build_object(
         'enrichConsumerCreatePaid', false,
         'enrichConsumerCreatePriceCents', 100,
         'enrichConsumerCreateStartsPerIpHour', 10
       ) || enrichment_config
 where id = 1
   and jsonb_typeof(enrichment_config) = 'object';

-- ── The cron, every 5 minutes ────────────────────────────────────────────
-- Kill switch: select cron.unschedule('sync-place-creates');
-- The migration lands a few minutes before the function deploys, so a tick
-- or two may 404; the next one sweeps everything due.
select cron.unschedule('sync-place-creates')
where exists (select 1 from cron.job where jobname = 'sync-place-creates');

select cron.schedule(
  'sync-place-creates',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://yjalywfzdelacdzccpgb.supabase.co/functions/v1/supabase-cron-sync-place-creates',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'scheduler_service_role_key'
      ),
      'X-Internal-Caller', 'pg_cron'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
