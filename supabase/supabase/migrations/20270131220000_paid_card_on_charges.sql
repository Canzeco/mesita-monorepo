-- MESITA-6798 — the card a charge was paid with, as Stripe reported it, so a
-- voucher ticket and a visit ticket can say "Visa ·· 4242".
--
-- Read from the charge itself (payment_method_details), never from the
-- guest's saved cards today: a card removed later is still the card that
-- paid. Written once, beside Stripe's fee, by the same writer
-- (_shared/wallet/stripe-fee.ts recordStripeFee).
--
--   card_brand  Stripe's brand word: visa, mastercard, amex …
--   card_last4  the card's last four digits. Never more of the number.
--
-- Which phone wallet paid (Apple Pay, Google Pay) is already pay_with.
-- Additive: both null on every row stored before this and on a charge that
-- was not a card.

alter table public.wallet_purchases
  add column if not exists card_brand text,
  add column if not exists card_last4 text;
alter table public.wallet_payments
  add column if not exists card_brand text,
  add column if not exists card_last4 text;

alter table public.wallet_purchases drop constraint if exists wallet_purchases_paid_card_chk;
alter table public.wallet_purchases add constraint wallet_purchases_paid_card_chk
  check ((card_brand is null and card_last4 is null)
    or (coalesce(card_brand ~ '^[a-z_]{2,32}$', false) and coalesce(card_last4 ~ '^[0-9]{4}$', false)));
alter table public.wallet_payments drop constraint if exists wallet_payments_paid_card_chk;
alter table public.wallet_payments add constraint wallet_payments_paid_card_chk
  check ((card_brand is null and card_last4 is null)
    or (coalesce(card_brand ~ '^[a-z_]{2,32}$', false) and coalesce(card_last4 ~ '^[0-9]{4}$', false)));

comment on column public.wallet_purchases.card_brand is 'MESITA-6798: the brand of the card Stripe charged. Null = not recorded or not a card.';
comment on column public.wallet_purchases.card_last4 is 'MESITA-6798: the last four digits of the card Stripe charged. Null with no brand.';
comment on column public.wallet_payments.card_brand is 'MESITA-6798: the brand of the card Stripe charged. Null = not recorded or not a card.';
comment on column public.wallet_payments.card_last4 is 'MESITA-6798: the last four digits of the card Stripe charged. Null with no brand.';
