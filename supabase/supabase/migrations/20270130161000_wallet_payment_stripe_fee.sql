-- MESITA-6656 — Stripe's processing fee on a bill's card charge, as Stripe
-- reported it: the twin of wallet_purchases' stripe_fee_* (MESITA-5603).
--
-- A bill paid by card through Mesita (MESITA-6653) is a direct charge on the
-- place's Stripe account with no Mesita fee: the place pays only Stripe's
-- fee. Business › Payments shows that fee on the Bill row, so it is read
-- from the charge's balance transaction when the payment settles (the
-- Connect receiver) or when the ledger finds a paid row without one, and
-- stored here. It is never estimated from a rate.
--
--   stripe_fee_cents     Stripe's fee on this row's charge (card part + tip),
--                        tax on the fee included, in hundredths.
--   stripe_fee_currency  the currency Stripe took it in.
--   stripe_fee_payer     whose balance Stripe took it from: 'account' (the
--                        place) or 'application' (Mesita).
--
-- Additive: three nullable columns, null on every row stored before this.

alter table public.wallet_payments
  add column if not exists stripe_fee_cents integer,
  add column if not exists stripe_fee_currency text,
  add column if not exists stripe_fee_payer text;

alter table public.wallet_payments drop constraint if exists wallet_payments_stripe_fee_chk;
alter table public.wallet_payments add constraint wallet_payments_stripe_fee_chk
  check (
    (stripe_fee_cents is null and stripe_fee_currency is null and stripe_fee_payer is null)
    or (
      stripe_fee_cents >= 0
      and stripe_fee_currency ~ '^[a-z]{3}$'
      and stripe_fee_payer in ('account', 'application')
    )
  );

comment on column public.wallet_payments.stripe_fee_cents is
  'MESITA-6656: Stripe''s processing fee on this row''s card charge (tax on the fee included), from the charge''s balance transaction. Null = not recorded; never estimated.';
comment on column public.wallet_payments.stripe_fee_currency is
  'MESITA-6656: the currency Stripe took its fee in. Null with no stored fee.';
comment on column public.wallet_payments.stripe_fee_payer is
  'MESITA-6656: whose balance paid Stripe''s fee: account (the place) or application (Mesita). Null with no stored fee.';
