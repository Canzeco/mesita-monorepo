-- MESITA-5610 (Genesis A6, point 18): the column comments on Mesita's fee say
-- what the columns mean today.
--
-- The comments written by 20261109103200_fee_billing.sql (MESITA-3461) say
-- 'application_fee' marks "rows before 2026-11-09" and 'invoice' means
-- "Mesita bills the place" on a place_fee_invoices invoice. Neither is true
-- any more:
--   · the fee invoice is gone (MESITA-5423): a place is never billed, and
--     place_fee_invoices does not exist;
--   · 'application_fee' is written today, by one writer, on a voucher charge
--     that carries Mesita's fee (MESITA-5548, behind money_config.collect_fee);
--   · 'invoice' is only the column's default: the charge carried no fee.
--
-- Comments only: no row, column, constraint, default or function changes.
-- Production held no row marked 'application_fee' on either table when this
-- was written (read 2026-12-04). Idempotent: a comment is replaced whole.

comment on column public.wallet_purchases.fee_collected is
  'Whether this voucher purchase''s charge carried Mesita''s fee. application_fee: the PaymentIntent was created with application_fee_amount = the stored application_fee_cents, so Stripe moved the fee to Mesita at the charge (MESITA-5548). Written before the PaymentIntent is created, on the lead and every basket follower, only while the row is opening and names no PaymentIntent, and only when money_config.collect_fee is on; never undone. invoice: the column default; the charge carried no fee and Mesita received nothing (the fee invoice the word names is gone, MESITA-5423). A refund Mesita makes returns the fee''s share only on an application_fee row.';

comment on column public.wallet_purchases.application_fee_cents is
  'Mesita''s fee on the voucher: floor(price x the place''s fee_bps / 10000) at the moment of the buy, on the price only, never the bonus (MESITA-5409). Computed once, when the purchase opens, and not rewritten after. Mesita receives it only when the charge carried it (fee_collected = application_fee, MESITA-5548); on any other row it is the fee that was not collected, and nothing bills it (MESITA-5423).';

comment on column public.wallet_payments.fee_collected is
  'Whether this payment''s card charge carried Mesita''s fee. No payment charge carries one today: every new row reads invoice, the column default, which bills nothing since the fee invoice was deleted (MESITA-5423). application_fee would mean Stripe moved the fee to Mesita at the charge; only voucher purchases do that (wallet_purchases.fee_collected, MESITA-5548).';

comment on column public.wallet_payments.application_fee_cents is
  'Mesita''s fee on the card part of the payment, never on the tip, as recorded when the payment opened. No payment charge carries an application fee today and nothing bills this amount (the fee invoice is gone, MESITA-5423); see fee_collected.';
