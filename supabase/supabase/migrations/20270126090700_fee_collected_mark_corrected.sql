-- MESITA-5838 (Genesis A6, point 18): the comment on
-- wallet_purchases.fee_collected says what the column means now.
--
-- 20270103071300_fee_collected_comments.sql (MESITA-5610) says the mark
-- 'application_fee' is "never undone". Since MESITA-5838 one statement
-- undoes it: the same buy tap's replay finds the purchase's PaymentIntent
-- already took money (or is taking it) WITHOUT the fee over rows marked
-- 'application_fee' (the first try died before its own check). That charge is
-- never cancelled; its rows' mark goes back to 'invoice', so no row says "fee
-- taken at the charge" over a charge that took none and a refund never asks
-- Stripe for a fee that does not exist.
--
-- Comment only: no row, column, constraint, default or function changes.
-- Idempotent: a comment is replaced whole.

comment on column public.wallet_purchases.fee_collected is
  'Whether this voucher purchase''s charge carried Mesita''s fee. application_fee: the PaymentIntent was created with application_fee_amount = the stored application_fee_cents, so Stripe moved the fee to Mesita at the charge (MESITA-5548). Written before the PaymentIntent is created, on the lead and every basket follower, only while the row is opening and names no PaymentIntent, and only when money_config.collect_fee is on. Undone only when the purchase''s PaymentIntent took money without the fee anyway (the same tap''s replay, MESITA-5838): the rows naming it go back to invoice and the charge stands. invoice: the column default; the charge carried no fee and Mesita received nothing (the fee invoice the word names is gone, MESITA-5423). A refund Mesita makes returns the fee''s share only on an application_fee row.';
