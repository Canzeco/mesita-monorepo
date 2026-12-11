-- MESITA-6577 (Pato 2026-12-11: "Referral only works when buying the place,
-- adding the place, not when upgrading subscription of a place that has
-- already being added"): a partner code applies to every add-a-place
-- purchase, Pro and Max sold as a yearly subscription included. Its 10%
-- comes off the add's first invoice only (a duration-once Stripe coupon);
-- the yearly price never changes. Upgrades and renewals of a place already
-- added still refuse a code (business-premier-start, subscription-checkout).
--
-- 20270128230000 refused a code on a subscription row; that CHECK goes. The
-- discounted row's own rule (list - discount = amount) still binds.

alter table public.place_creation_payments
  drop constraint if exists place_creation_payments_subscription_code_check;
