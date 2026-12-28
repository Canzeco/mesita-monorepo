-- MESITA-8092 (Pato, 2026-12-27: no cashback, a bonus only by prepaying):
-- every place sells three vouchers.
--   Small   voucher_200   MX$200    US$10   CA$10   +5%
--   Medium  voucher_1000  MX$500    US$25   CA$25   +10%  (back on sale, at a new price)
--   Big     voucher_5000  MX$2,000  US$100  CA$100  +20%  (was +10%)
-- Medium went off sale in code on MESITA-6667 (OFF_SALE_VOUCHERS, now empty)
-- and kept MX$1,000 / US$50 / CA$50 only for the ladder CHECKs. Its price is
-- typed in voucher_prices_cents: MX$500 is 2.5 times Small and
-- medium_price_mult is a whole number, so that column stays 5, a number the
-- row keeps only for cashback_defaults_price_mult_ladder_check; nothing
-- prices from it (functions/_shared/wallet/money.ts voucherPricesFrom).
-- Small's bonus (500) and Medium's (1000) do not move. Big's +20% stays under
-- a bid's +30% / +40% (bid_config), so buying at once never pays more than
-- waiting on a bid.
-- Only the package row and its seeds move: a stored purchase keeps the price
-- and the bonus it was bought with. Pato dictated these numbers, so the row
-- is set whatever it held.
-- The ranking (place_commerce_points, place_vouchers_on) is not touched:
-- Medium earns no point.
--
-- Lock: one row of cashback_defaults, ACCESS EXCLUSIVE on the table for the
-- two defaults (no rewrite), and the place_settings rows the last statement
-- turns on (none in production when this was written: no place sold Small).
--
-- Rollback: a follow-up migration that sets big_bonus_bps and the Medium
-- prices back the same way and puts voucher_1000 in OFF_SALE_VOUCHERS again.
-- A voucher sold at +20% keeps it.

update public.cashback_defaults
   set big_bonus_bps = 2000,
       voucher_prices_cents = '{"mxn": {"voucher_200": 20000, "voucher_1000": 50000, "voucher_5000": 200000}, "usd": {"voucher_200": 1000, "voucher_1000": 2500, "voucher_5000": 10000}, "cad": {"voucher_200": 1000, "voucher_1000": 2500, "voucher_5000": 10000}}'::jsonb,
       updated_at = now(),
       updated_by = 'MESITA-8092'
 where id;

alter table public.cashback_defaults
  alter column big_bonus_bps set default 2000,
  alter column voucher_prices_cents set default '{"mxn": {"voucher_200": 20000, "voucher_1000": 50000, "voucher_5000": 200000}, "usd": {"voucher_200": 1000, "voucher_1000": 2500, "voucher_5000": 10000}, "cad": {"voucher_200": 1000, "voucher_1000": 2500, "voucher_5000": 10000}}'::jsonb;

comment on column public.cashback_defaults.medium_price_mult is
  'MESITA-8092: prices nothing. Medium''s price is typed in voucher_prices_cents (MX$500 is 2.5 times Small); this whole number stays only for cashback_defaults_price_mult_ladder_check.';

-- A place's Medium switch starts where its Small switch is: a place that
-- sells Small sells Medium too, a place that sells none (or only Big) is
-- untouched. Turning a voucher On fires the two turn-on guards on
-- place_settings, and either one raising would roll this whole migration
-- back, so the rows are filtered by the guards' own conditions and a place
-- they would refuse is skipped, never raised:
--   internal.place_payment_settings_loyalty_cards_guard: raises when the row
--     holds loyalty_cards (cashback_off), and when the place's open Commerce
--     account has no signed agreement that has not ended (loyalty_cards_unsigned);
--   internal.place_payment_settings_stripe_guard: raises when the place has
--     no payments account that takes cards (needs_stripe).
-- A place Mesita switched vouchers off at (admin_vouchers_off) is skipped
-- too. prepayments is not written: it is already On wherever Small sells.
update public.place_settings s
   set voucher_1000 = true
 where s.voucher_200
   and not s.voucher_1000
   and not coalesce(s.admin_vouchers_off, false)
   and not coalesce(s.loyalty_cards, false)
   and exists (
     select 1 from public.loyalty_cards_contracts c
      where c.commerce_account_id = internal.commerce_account_open_id(s.place_id)
        and c.ended_at is null)
   and exists (
     select 1 from public.place_payment_accounts a
      where a.place_id = s.place_id and a.charges_enabled);
