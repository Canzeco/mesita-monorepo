-- MESITA-7907: three database comments say what is true today.
--
-- Comments only: three COMMENT ON statements, no DDL beyond the catalog row,
-- no data change, nothing a caller can observe. Each takes a brief
-- SHARE UPDATE EXCLUSIVE lock on its table and rewrites nothing. Idempotent:
-- running it again writes the same text.
--
-- What was false (production pg_description, read-only, 2026-12-25):
--   - consumers.plan named guest_class and admin_set_guest_standing: neither
--     exists (no column, no function), and a checkout exists.
--   - consumers.reservation_cap_override named admin_set_guest_reservation_cap
--     (no such function; no function body names the column at all) and the
--     file _shared/reservation-cap.ts (it is _shared/reservations/).
--   - reservation_calls named four legs and reservation_calls_mirror:
--     reservation_calls_kind_check allows attempt and notice only, the mirror
--     does not exist, and the rows are made by a trigger.
--
-- What the new text was checked against, same day:
--   - consumers_plan_check: plan = ANY ('free', 'premium').
--     _shared/consumers/guest-plan.ts (planPatch, syncPlan) is the one writer
--     in code; consumer-profile-update refuses the field.
--   - consumers_reservation_cap_override_check: null or 0..1000. Read by
--     monthlyReservationCap() in _shared/reservations/reservation-cap.ts;
--     no function, Edge Function or console writes it; no row has it set.
--   - trigger reservations_calls_create AFTER INSERT ON reservations runs
--     internal.reservation_calls_create (inserts the rows);
--     reservation_write inserts and updates; reservation_insert_capped
--     updates; reservation_release_idle_claims only reads. No Edge Function
--     writes the table directly.
--
-- Rollback: a follow-up migration re-applies the previous text, verbatim:
--   comment on column public.consumers.plan is
--     'MESITA-2560: the subscription, free or premium. Independent of guest_class. Operator-set (admin_set_guest_standing) until a checkout exists; then derived from the subscription with an end date.';
--   comment on column public.consumers.reservation_cap_override is
--     'MESITA-2555: operator-set monthly reservation cap for this guest (0..1000). Null = the plan''s cap (_shared/reservation-cap.ts). Written only by admin_set_guest_reservation_cap.';
--   comment on table public.reservation_calls is
--     'One reservation''s four call legs (attempt, callback, notice, reminder): MESITA-5451. Written only by reservation_write and, until the old columns go, reservation_calls_mirror.';

comment on column public.consumers.plan is
  'MESITA-2560: the guest''s plan, free or premium (consumers_plan_check). premium is Mesita One, off at launch. Either an operator grant (premium with no subscription) or derived from the Stripe subscription that consumer-plan-get reads back (_shared/consumers/guest-plan.ts); no client writes it. docs/consumers/plan.md.';

comment on column public.consumers.reservation_cap_override is
  'MESITA-2555: operator lever, this guest''s own monthly reservation cap (0..1000, 0 blocks reserving). Null = the one number for every guest (app_limits reservations_per_guest_month). Read by _shared/reservations/reservation-cap.ts; no function or screen writes it.';

comment on table public.reservation_calls is
  'One reservation''s two call legs (attempt, notice), one row per kind: MESITA-5451. Rows created by trigger reservations_calls_create (internal.reservation_calls_create) when the reservation is inserted; written after that by reservation_write and reservation_insert_capped.';
