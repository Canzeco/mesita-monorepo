# Catalog and prices

Every place sells the same two vouchers at the same prices and bonuses; only the switches are the place's. The prices and bonuses live in one configuration row Mesita edits on Admin › Payments, and the code holds the seed and the fallback. This file is the catalog, where its numbers live, how they change, and the checkout lines printed with them.

## The two vouchers

| Size | Key | Guest pays | Bonus | Guest gets | Per basket |
| --- | --- | --- | --- | --- | --- |
| Small | `voucher_200` | MX$200 · US$10 · CA$10 | +10% | MX$220 | up to 5 |
| Big | `voucher_5000` | MX$2,000 · US$100 · CA$100 | +20% | MX$2,400 | 1 |

- **Small** is a cheap first try. Its bonus lands three hours later, so it is spent on a return visit.
- **Big** is the default pick on the Offers page and the voucher a place card previews. A charge holding a Big asks the bank for 3-D Secure (`threeDSecureFor` in `_shared/wallet/voucher-card-gates.ts`). A guest who wants more buys again.
- **The keys keep older amounts in their names** (a renamed key resets live configuration). Every surface reads the size and price from the catalog, never the number in a key's name (`VOUCHER_SIZES` in `_shared/wallet/money.ts`).
- **No fixed bonus sits above the bid floor** (20%, [Bids](../bids/README.md)): buying at once never pays more than waiting on a bid.
- **The place's credit line caps the total.** Each voucher draws its face value on the place's lines; when the cheapest no longer fits, the place reads "Sold out" ([Credit lines › Capacity](../credit-lines/capacity.md)).
- **Currencies.** Vouchers sell in MXN, USD and CAD only (`VOUCHER_CURRENCY_LIST`), each place in its own currency. Other countries are listed with the reason on Admin (`UNSUPPORTED_COUNTRIES`).

## Where the numbers live

- **The package row**, `cashback_defaults` (one row), holds each voucher's price typed per currency (`voucher_prices_cents`: `{mxn|usd|cad: {voucher_200, voucher_1000, voucher_5000}}`) and each bonus in basis points (`small_bonus_bps`, `medium_bonus_bps`, `big_bonus_bps`). The bonus amount is worked out from the percent. A currency with no valid typed row falls back to a base times a multiplier (`voucher_base_cents`, `*_price_mult`).
- **The code is only the seed and the fallback**: `VOUCHER_CATALOG`, `OFFER_PACKAGE` and `VOUCHER_PRICE_CENTS` in `_shared/wallet/money.ts`, used when the row or a number is missing.
- **Read fresh on every offer and every buy** (`readVoucherPrices`, `readCashbackRates` in `_shared/wallet/cashback.ts`). A stored purchase keeps its own price, bonus and fee, so a change never moves a voucher already bought.
- **Limits a price obeys**, held twice (TypeScript in `money.ts` and CHECKs on the row): at least Stripe's minimum charge in its currency (`MIN_CHARGE_CENTS`), at most 999,999.99 (Stripe's ceiling, `VOUCHER_PRICE_MAX_CENTS`), and Small ≤ Medium ≤ Big; each bonus between 0 and +50%, Small ≤ Medium ≤ Big.
- **A price that moved while the guest looked** is refused at the buy door with 409 `price_changed` and the current lines: every basket line carries `expected_cents` (the price and credit the guest saw), and a line that differs is never charged.
- **Which currencies sell stays in code.** Mesita's fee is not here: it is a constant, 5% on vouchers ([Pricing › Mesita's fee](../pricing/mesitas-fee.md)).

## Changing prices and bonuses

Prices and bonuses are edited in the price boxes of **Admin › Payments** (`/payments`). Each voucher box saves its price per currency and its bonus percent through `admin-pricing-save`. `admin-pricing-get` answers one stamp for the vouchers (`voucher_stamp`) and one for the place and Premier prices (`platform_stamp`); a save must send its section's stamp back, and a missing or stale stamp answers 409 `config_conflict` and writes nothing, so two admins never overwrite each other. Each save judges the whole section first (`voucherPricesRuleBroken`, `packageRuleBroken`), then writes one UPDATE conditional on the read's `updated_at`. The older door `admin-cashback-defaults-save` takes no price, voucher bonus or fee: it answers 400 `moved_to_pricing` or `fee_locked`.

The same page keeps the rest of the money configuration: the preview order (which voucher a card previews), the money switches (the buying pause, the express wallets, the pay window, Pay Bill's grace times), the checkout copy, voucher sales, the Pay Bill offer stats and Money issues. A save that turns the buying pause on or off, or switches off the last express wallet, asks first. [Admins › Configurations](../admins/configurations.md).

Until a place sells, the numbers are a guess: Admin › Payments shows what sells and changes it without code.

## Off sale and retired keys

- **Medium** (`voucher_1000`, MX$1,000 +20%) is off sale. It stays in the catalog so its numbers keep the ladder CHECKs (Small ≤ Medium ≤ Big). Admin › Payments has no Medium box: a save of Small or Big moves Medium's price and bonus between theirs (MESITA-7271). `business-payment-set` refuses to turn it on (400 `unknown_switch`) but still takes Off, and `place_payment_points` (the ranking's payment points) never counts it.
- **Welcome** (`voucher_welcome`) is off sale. Its key stays only so Welcome purchases already in `wallet_purchases` still read; the table holds at most one per guest per place, whatever [Commerce account](../credit-lines/commerce-accounts.md) the place is on. No app shows it, a buy answers 409 `not_available`, and it is no switch (400 `unknown_switch`); every answer that carries a place's settings names it false.
- Both are in `OFF_SALE_VOUCHERS` (`_shared/wallet/money-state.ts`, byte-identical in `packages/place-profile/src/money-state.ts`): no list shows them, no preview picks them, and the buy door refuses them whatever a stored switch says.
- **Story and VIP** are retired keys (`RETIRED_VOUCHERS` in `voucher-basket.ts`): a buy naming one answers 409 `voucher_retired`.

## The checkout copy

`money_config.checkout_copy` holds four lines, each in English and Spanish, validated by one leaf (`_shared/wallet/checkout-copy.ts`):

| Line | Default (English) | Where it shows |
| --- | --- | --- |
| `no_refund` | "Credits are not refundable." | Under Buy Credits and on the voucher ticket |
| `invoice` | "Need an invoice? Ask the restaurant directly." | Under Buy Credits and on the voucher ticket |
| `staff_refund` | "Voucher purchases are not refunded. If a charge was a mistake, write to Mesita." | Where an owner would look for a voucher refund |
| `place_no_refund` | "No refunds once the place is added or the plan starts." | On what a place pays Mesita |

The guest's offer carries only the first two. A missing or bad line reads its default, so the lawyer's wording changes without a deploy. A line is one line of visible text, at most 300 characters: a save holding a control character, an invisible format character (bidi controls, zero-width characters, soft hyphen; an emoji joined with a zero-width joiner is refused), a tag character or a Hangul filler is refused with a sentence naming the code point. The admin card saves only with the stamp it loaded; without one it says to reload and sends nothing. The words that explain credits to a guest (in person only, never expire, the tip) live in `packages/place-profile/src/lib/credits-help.ts`.
