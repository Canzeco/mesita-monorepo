-- MESITA-5586: no voucher price can pass Stripe's charge limit.
--
-- The four voucher prices are configuration on the package row
-- (cashback_defaults, MESITA-5551): a base per currency (voucher_base_cents,
-- 1.00 to 10,000.00) times a multiplier per voucher (1 to 1000). Those two
-- ranges alone let a price reach 1,000,000,000 centavos, and Stripe refuses a
-- charge above 99,999,999 in the currency's smallest unit. Admin › Offers now
-- edits the base and the multipliers, so the row itself refuses any
-- base × multiplier above 99,999,999: the save door
-- (admin-cashback-defaults-save, voucherPriceRuleBroken) names the rule
-- first, and this CHECK is the last word when two saves meet (one raised a
-- base, the other a multiplier, each fine on the row it read).
--
-- The three selling currencies (mxn, usd, cad) have two decimals, so the
-- stored centavos are Stripe's unit. The dearest price is the largest base
-- times the largest multiplier, so one product covers all twelve prices.
-- TWIN of VOUCHER_PRICE_MAX_CENTS (_shared/wallet/money.ts).
--
-- Safe on live data: the live row holds the seed (MX$100, US$5, CA$5 and
-- ×1, ×1, ×10, ×100), whose dearest price is 1,000,000 centavos; the ranges
-- of MESITA-5551 stay as they are. No function on main writes a price column.
-- A base of the wrong shape is cashback_defaults_voucher_base_check's to
-- refuse: this CHECK only keeps its own casts behind the type test.
--
-- Rollback: drop the constraint.

alter table public.cashback_defaults
  drop constraint if exists cashback_defaults_voucher_price_cap_check;
alter table public.cashback_defaults
  add constraint cashback_defaults_voucher_price_cap_check check (
    case
      when jsonb_typeof(voucher_base_cents) <> 'object' then true
      when jsonb_typeof(voucher_base_cents -> 'mxn') is distinct from 'number'
        or jsonb_typeof(voucher_base_cents -> 'usd') is distinct from 'number'
        or jsonb_typeof(voucher_base_cents -> 'cad') is distinct from 'number' then true
      else
        greatest(
          (voucher_base_cents ->> 'mxn')::numeric,
          (voucher_base_cents ->> 'usd')::numeric,
          (voucher_base_cents ->> 'cad')::numeric
        ) * greatest(welcome_price_mult, small_price_mult, medium_price_mult, big_price_mult) <= 99999999
    end
  );

comment on constraint cashback_defaults_voucher_price_cap_check on public.cashback_defaults is
  'MESITA-5586: no voucher price (a currency''s base × a voucher''s multiplier) is above 99,999,999 centavos, the most Stripe charges. TWIN of VOUCHER_PRICE_MAX_CENTS in _shared/wallet/money.ts.';
