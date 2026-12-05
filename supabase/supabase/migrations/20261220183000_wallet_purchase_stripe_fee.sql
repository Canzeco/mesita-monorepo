-- MESITA-5603 — Stripe's processing fee on a voucher purchase, as Stripe
-- reported it.
--
-- The admin console's voucher ticket shows the owner's breakdown plus two
-- lines only Mesita sees: Stripe's processing fee on the charge and Mesita's
-- net. Until now no row held Stripe's fee. It is read from the charge's
-- balance transaction when the payment settles (the Connect receiver) or the
-- first time staff open the ticket, and stored here. It is never estimated
-- from a rate: a row with no stored fee reads "not recorded".
--
--   stripe_fee_cents     this row's part of Stripe's fee on its charge, tax
--                        on the fee included, in hundredths. A basket's rows
--                        share one charge; its fee is spread over them by
--                        price, so the parts add up to Stripe's number.
--   stripe_fee_currency  the currency Stripe took it in (the account's
--                        settlement currency).
--   stripe_fee_payer     whose balance Stripe took it from: 'account' (the
--                        place) or 'application' (Mesita).
--
-- Additive: three nullable columns, all null on every row stored before
-- this. No function reads them but the admin voucher sales read.

alter table public.wallet_purchases
  add column if not exists stripe_fee_cents integer,
  add column if not exists stripe_fee_currency text,
  add column if not exists stripe_fee_payer text;

alter table public.wallet_purchases drop constraint if exists wallet_purchases_stripe_fee_chk;
alter table public.wallet_purchases add constraint wallet_purchases_stripe_fee_chk
  check (
    (stripe_fee_cents is null and stripe_fee_currency is null and stripe_fee_payer is null)
    or (
      stripe_fee_cents >= 0
      and stripe_fee_currency ~ '^[a-z]{3}$'
      and stripe_fee_payer in ('account', 'application')
    )
  );

comment on column public.wallet_purchases.stripe_fee_cents is
  'MESITA-5603: this row''s part of Stripe''s processing fee on its charge (tax on the fee included), from the charge''s balance transaction. Null = not recorded; never estimated.';
comment on column public.wallet_purchases.stripe_fee_currency is
  'MESITA-5603: the currency Stripe took its fee in. Null with no stored fee.';
comment on column public.wallet_purchases.stripe_fee_payer is
  'MESITA-5603: whose balance paid Stripe''s fee: account (the place) or application (Mesita). Null with no stored fee.';
