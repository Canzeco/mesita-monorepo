-- MESITA-5712 — the plan bought with a place is started once the place
-- exists, and its fate is kept on the payment row.
--
-- One payment creates the place and starts the chosen plan (Genesis H1). The
-- place's create and the plan's start are two steps: once the row is
-- `created`, premier_add_days(place, tier, 365, 'purchase', buyer,
-- 'place_create:<row id>') starts the plan. A grant that errors is retried
-- by the return poll and cron-place-creates-sync; it never refunds the place.
-- A grant premier_add_days refuses (the place was paused, archived or already
-- holds a year of days) refunds the plan's part only.
--
--   plan_status          none (no plan, or the row never reached created)
--                        · pending (created, the grant not yet written)
--                        · granted · refund_pending · refunded · disputed
--   plan_grant_attempts  grants that errored (not refused); the sweep keeps
--                        trying, logging `plan_grant_failed` from the 3rd
--   plan_granted_at      when the days were written
--   plan_refund_code     premier_add_days's refusal code, when refused
--   plan_refund_id       the Stripe refund of the plan's part
--   plan_refunded_at     when that refund landed
--
-- Additive: every existing row reads plan_status 'none' from the default (no
-- table rewrite, no UPDATE; no row has a plan yet). Safe to run twice.

alter table public.place_creation_payments
  add column if not exists plan_status text not null default 'none',
  add column if not exists plan_grant_attempts integer not null default 0,
  add column if not exists plan_granted_at timestamptz,
  add column if not exists plan_refund_code text,
  add column if not exists plan_refund_id text,
  add column if not exists plan_refunded_at timestamptz;

alter table public.place_creation_payments
  drop constraint if exists place_creation_payments_plan_status_check,
  drop constraint if exists place_creation_payments_plan_status_tier_check;

alter table public.place_creation_payments
  add constraint place_creation_payments_plan_status_check
    check (plan_status in ('none', 'pending', 'granted', 'refund_pending', 'refunded', 'disputed')),
  -- A row with no plan never has a plan to grant or refund.
  add constraint place_creation_payments_plan_status_tier_check
    check (plan_tier > 0 or plan_status = 'none');

comment on column public.place_creation_payments.plan_status is
  'MESITA-5712: the plan bought with the place: none · pending (place created, days not yet written) · granted · refund_pending · refunded · disputed (the plan''s part, after premier_add_days refused).';
comment on column public.place_creation_payments.plan_grant_attempts is
  'MESITA-5712: plan grants that errored; the sweep retries them.';
comment on column public.place_creation_payments.plan_granted_at is
  'MESITA-5712: when premier_add_days wrote the plan''s 365 days (request_id place_create:<id>).';
comment on column public.place_creation_payments.plan_refund_code is
  'MESITA-5712: premier_add_days''s refusal code when the plan could not start.';
comment on column public.place_creation_payments.plan_refund_id is
  'MESITA-5712: the Stripe refund of plan_amount_cents after a refused grant.';
comment on column public.place_creation_payments.plan_refunded_at is
  'MESITA-5712: when the plan''s part was refunded.';

-- The sweep reads the few rows whose plan is still owed.
create index if not exists place_creation_payments_plan_due_idx
  on public.place_creation_payments (livemode, created_at)
  where plan_status in ('pending', 'refund_pending');
