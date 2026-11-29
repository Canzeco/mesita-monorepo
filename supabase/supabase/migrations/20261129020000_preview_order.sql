-- MESITA-5158: the order a Prepay preview picks its one voucher in, set from
-- Admin › Offers (Pato, 2026-11-28: "first the welcome if available, then
-- medium if available, then small if available, then big available … add
-- that configuration to decide which item must be shown at the top").
--
-- One order for every place, on the package row (cashback_defaults, id = true)
-- beside the bonuses it already holds. The default is today's fixed order
-- (PREVIEW_ORDER, MESITA-5134): Welcome → Medium → Small → Big, so nothing
-- moves until an admin saves another. The history trigger stores whole rows,
-- so every order change is logged with no change to it.
--
-- The CHECK: exactly four entries, one dimension, and all four keys present,
-- which together mean a permutation (a null fails the containment).

alter table public.cashback_defaults
  add column if not exists preview_order text[] not null
    default '{voucher_welcome,voucher_1000,voucher_200,voucher_5000}';

alter table public.cashback_defaults
  drop constraint if exists cashback_defaults_preview_order_check;
alter table public.cashback_defaults
  add constraint cashback_defaults_preview_order_check check (
    cardinality(preview_order) = 4
    and array_ndims(preview_order) = 1
    and preview_order @> '{voucher_welcome,voucher_1000,voucher_200,voucher_5000}'::text[]
  );

comment on column public.cashback_defaults.preview_order is
  'MESITA-5158: the order a Prepay preview (Home and Search cards, the place screen, the Wallet) picks its one voucher in: the first of these the place sells to this guest, after Welcome takes Small''s place. A permutation of voucher_welcome, voucher_1000 (Medium), voucher_200 (Small), voucher_5000 (Big); default Welcome → Medium → Small → Big. Edited from Admin › Offers › Prepay preview (admin-web-save-cashback-defaults).';
