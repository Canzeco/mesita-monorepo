-- MESITA-5551: the four voucher prices are configuration, changed without a
-- deploy (Pato, 2026-12-04, Genesis B1 point 9: "the four prices are global
-- configuration, editable without a deploy"). This reverses MESITA-3918
-- ("must not be directly configurable").
--
-- The prices were code constants (_shared/wallet/money.ts): a base per
-- currency (MX$100, US$5, CA$5) times a multiplier per voucher (Welcome ×1,
-- Small ×1, Medium ×10, Big ×100). Both move onto the package row
-- (cashback_defaults, id = true), beside the bonuses it already holds:
--
--   voucher_base_cents   jsonb   {"mxn": 10000, "usd": 500, "cad": 500}
--   welcome_price_mult   integer 1
--   small_price_mult     integer 1
--   medium_price_mult    integer 10
--   big_price_mult       integer 100
--
-- A voucher's price in a currency = that currency's base × the voucher's
-- multiplier. The defaults are exactly the code's constants, so nothing moves
-- until someone saves another number; the code constants stay as the seed and
-- the fallback (a missing row or number reads them). Which currencies sell
-- stays in code (VOUCHER_CURRENCY_LIST): the base must name exactly those
-- three, so a new currency is a migration and a code change together.
--
-- Additive and safe on live data: five columns with defaults on a one-row
-- table. A purchase stores its own price (wallet_purchases.amount_cents), so
-- no bought voucher moves. The history trigger (cashback_defaults_log) stores
-- whole rows, so every price change is logged with no change to it.
--
-- Rollback: drop the three constraints and the five columns.

alter table public.cashback_defaults
  add column if not exists voucher_base_cents jsonb not null
    default '{"mxn": 10000, "usd": 500, "cad": 500}'::jsonb,
  add column if not exists welcome_price_mult integer not null default 1,
  add column if not exists small_price_mult integer not null default 1,
  add column if not exists medium_price_mult integer not null default 10,
  add column if not exists big_price_mult integer not null default 100;

-- The base: an object with exactly the three selling currencies, each a whole
-- number of centavos from 1.00 to 10,000.00. CASE keeps the cast behind the
-- type test, so a wrong shape is refused as a CHECK (23514), never a cast
-- error.
alter table public.cashback_defaults
  drop constraint if exists cashback_defaults_voucher_base_check;
alter table public.cashback_defaults
  add constraint cashback_defaults_voucher_base_check check (
    case
      when jsonb_typeof(voucher_base_cents) <> 'object' then false
      when not (voucher_base_cents ?& array['mxn', 'usd', 'cad']) then false
      when (voucher_base_cents - array['mxn', 'usd', 'cad']) <> '{}'::jsonb then false
      when jsonb_typeof(voucher_base_cents -> 'mxn') <> 'number'
        or jsonb_typeof(voucher_base_cents -> 'usd') <> 'number'
        or jsonb_typeof(voucher_base_cents -> 'cad') <> 'number' then false
      else
        (voucher_base_cents ->> 'mxn')::numeric between 100 and 1000000
        and (voucher_base_cents ->> 'usd')::numeric between 100 and 1000000
        and (voucher_base_cents ->> 'cad')::numeric between 100 and 1000000
        and (voucher_base_cents ->> 'mxn')::numeric = trunc((voucher_base_cents ->> 'mxn')::numeric)
        and (voucher_base_cents ->> 'usd')::numeric = trunc((voucher_base_cents ->> 'usd')::numeric)
        and (voucher_base_cents ->> 'cad')::numeric = trunc((voucher_base_cents ->> 'cad')::numeric)
    end
  );

-- The multipliers: 1 to 1000 each (so the dearest price, 10,000.00 × 1000,
-- still fits an integer of centavos), and the sizes in order.
alter table public.cashback_defaults
  drop constraint if exists cashback_defaults_price_mult_range_check;
alter table public.cashback_defaults
  add constraint cashback_defaults_price_mult_range_check check (
    welcome_price_mult between 1 and 1000
    and small_price_mult between 1 and 1000
    and medium_price_mult between 1 and 1000
    and big_price_mult between 1 and 1000
  );

alter table public.cashback_defaults
  drop constraint if exists cashback_defaults_price_mult_ladder_check;
alter table public.cashback_defaults
  add constraint cashback_defaults_price_mult_ladder_check check (
    small_price_mult <= medium_price_mult and medium_price_mult <= big_price_mult
  );

comment on column public.cashback_defaults.voucher_base_cents is
  'MESITA-5551: the base voucher price per currency, in centavos, keyed by the lower-case currency code: exactly mxn, usd and cad (the currencies that sell, VOUCHER_CURRENCY_LIST in _shared/wallet/money.ts). A voucher''s price = this base × its *_price_mult. Default MX$100, US$5, CA$5, the code''s seed. Read fresh by readVoucherPrices (_shared/wallet/cashback.ts) at every offer and every buy; a purchase keeps the price it was opened at.';
comment on column public.cashback_defaults.welcome_price_mult is
  'MESITA-5551: Welcome''s price as a multiple of voucher_base_cents (default 1: Small''s price).';
comment on column public.cashback_defaults.small_price_mult is
  'MESITA-5551: Small''s (voucher_200) price as a multiple of voucher_base_cents (default 1).';
comment on column public.cashback_defaults.medium_price_mult is
  'MESITA-5551: Medium''s (voucher_1000) price as a multiple of voucher_base_cents (default 10).';
comment on column public.cashback_defaults.big_price_mult is
  'MESITA-5551: Big''s (voucher_5000) price as a multiple of voucher_base_cents (default 100).';
