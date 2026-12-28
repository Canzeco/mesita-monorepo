# Catalog and prices

Every place sells the same two vouchers at the same prices and bonuses; only the switches are the place's. The prices and bonuses live in one configuration row Mesita edits on Admin › Pricing, and the code holds the seed and the fallback. This file is the catalog, where its numbers live, how they change, and the checkout lines printed with them.

## The two vouchers

| Size | Key | Guest pays | Bonus | Guest gets | Per basket |
| --- | --- | --- | --- | --- | --- |
| Small | `voucher_200` | MX$200 · US$10 · CA$10 | +5% | MX$210 | up to 5 |
| Big | `voucher_5000` | MX$2,000 · US$100 · CA$100 | +10% | MX$2,200 | 1 |

- **Small** is a cheap first try. Its bonus lands three hours later, so it is spent on a return visit.
- **Big** is the default pick on the Offers page and the voucher a place card previews. A charge holding a Big asks the bank for 3-D Secure (`threeDSecureFor` in `_shared/wallet/voucher-card-gates.ts`). A guest who wants more buys again.
- **The keys keep older amounts in their names** (a renamed key resets live configuration). Every surface reads the size and price from the catalog, never the number in a key's name (`VOUCHER_SIZES` in `_shared/wallet/money.ts`).
- **No voucher's bonus sits above a bid's** (+30% on a Small Bid, +40% on a Big Bid, [Bids](../bids/README.md)): buying at once never pays more than waiting on a bid. Mesita's package holds this, at +5% and +10% (Pato, 2026-12-26, MESITA-8046; +10% and +20% before). The package's ceiling does not: it still allows +50%, the number the Merchant terms print, so a voucher bonus above +30% is refused by nobody and must not be set (MESITA-7787).
- **The place's balance limit caps the total.** Each voucher draws its face value on it; when the cheapest no longer fits, the place reads "Sold out" ([Balance limit › Capacity](../credit-lines/capacity.md)).
- **Currencies.** Vouchers sell in MXN, USD and CAD only (`VOUCHER_CURRENCY_LIST`), each place in its own currency. A place in another currency sells none.

## Decided, not built: three vouchers

Pato settled a new ladder on 2026-12-27 (MESITA-8088). Nothing sells it yet: the app, the package row and Admin › Pricing still hold the two vouchers above, and this section changes no price.

| Size | Guest pays | Bonus |
| --- | --- | --- |
| Small | MX$200 | +5% |
| Medium | MX$500 | +10% |
| Big | MX$2,000 | +20% |

- **Medium comes back at a new price.** Its key (`voucher_1000`) and columns are still stored; it is off sale today (`OFF_SALE_VOUCHERS`).
- **Big goes from +10% to +20%**, still under a bid's bonus, so buying at once never pays more than waiting on a bid.
- **The bonus stays delayed** and is the only reward: no bill earns credit back ([Vocabulary › Money](../vocabulary/money.md)).
- Building it is its own issue: the prices and bonuses on the package row, Medium back on sale, and every page that says "two vouchers".

## Where the numbers live

- **The package row**, `cashback_defaults` (one row), holds each voucher's price typed per currency (`voucher_prices_cents`: `{mxn|usd|cad: {voucher_200, voucher_1000, voucher_5000}}`) and each bonus in basis points (`small_bonus_bps`, `medium_bonus_bps`, `big_bonus_bps`). The bonus amount is worked out from the percent. A currency with no valid typed row falls back to a base times a multiplier (`voucher_base_cents`, `*_price_mult`).
- **The code is only the seed and the fallback**: `VOUCHER_CATALOG`, `OFFER_PACKAGE` and `VOUCHER_PRICE_CENTS` in `_shared/wallet/money.ts`, used when the row or a number is missing.
- **Read fresh on every offer and every buy** (`readVoucherPrices`, `readCashbackRates` in `_shared/wallet/cashback.ts`). A stored purchase keeps its own price, bonus and fee, so a change never moves a voucher already bought.
- **Limits a price obeys**, held twice (TypeScript in `money.ts` and CHECKs on the row): at least Stripe's minimum charge in its currency (`MIN_CHARGE_CENTS`), at most 999,999.99 (Stripe's ceiling, `VOUCHER_PRICE_MAX_CENTS`), and Small ≤ Medium ≤ Big; each bonus between 0 and +50%, Small ≤ Medium ≤ Big.
- **A price that moved while the guest looked** is refused at the buy door with 409 `price_changed` and the current lines: every basket line carries `expected_cents` (the price and credit the guest saw), and a line that differs is never charged.
- **Which currencies sell stays in code.** Mesita's fee is not here: it is a constant, 5% on vouchers ([Pricing › Mesita's fee](../pricing/mesitas-fee.md)).

## Changing prices and bonuses

Prices and bonuses are edited in the price boxes of **Admin › Pricing** (`/payments`). Each voucher box saves its price per currency and its bonus percent through `admin-pricing-save`. `admin-pricing-get` answers one stamp for the vouchers (`voucher_stamp`) and one for the place and Premier prices (`platform_stamp`); a save must send its section's stamp back, and a missing or stale stamp answers 409 `config_conflict` and writes nothing, so two admins never overwrite each other. Each save judges the whole section first (`voucherPricesRuleBroken`, `packageRuleBroken`), then writes one UPDATE conditional on the read's `updated_at`.

The same page keeps the rest of the money configuration: the money switches (the buying pause, the express wallets, the pay window, Pay Bill's grace times), voucher sales, the Pay Bill offer stats and Money issues. A save that turns the buying pause on or off, or switches off the last express wallet, asks first. [Admins › Configurations](../admins/configurations.md).

Until a place sells, the numbers are a guess: Admin › Pricing shows what sells and changes it without code.

## Off sale and retired keys

- **Medium** (`voucher_1000`, MX$1,000 +10%) is off sale. It stays in the catalog so its numbers keep the ladder CHECKs (Small ≤ Medium ≤ Big). Admin › Pricing has no Medium box: a save of Small or Big moves Medium's price and bonus between theirs (MESITA-7271). `business-payment-set` refuses to turn it on (400 `unknown_switch`) but still takes Off, and `place_payment_points` (the ranking's commerce points) never counts it.
- It is the one key in `OFF_SALE_VOUCHERS` (`_shared/wallet/money-state.ts`, byte-identical in `packages/place-profile/src/money-state.ts`): no list shows it, no preview picks it, and the buy door refuses it whatever a stored switch says.
- **Welcome, Story and VIP** are deleted: no catalog, switch, price or screen knows them. Their keys are retired (`RETIRED_VOUCHERS` in `voucher-basket.ts`): a buy naming one answers 409 `voucher_retired`. Welcome was deleted for good on 2026-12-19 (MESITA-7490); production never sold one.

## The checkout copy

Four lines, each in English and Spanish, edited in Admin › Translation › Consumer, section Checkout, with one leaf for their defaults and rules (`_shared/wallet/checkout-copy.ts`):

| Line | Default (English) | Where it shows |
| --- | --- | --- |
| `no_refund` | "Credits are not refundable." | Under Buy Credits and on the voucher ticket |
| `invoice` | "Need an invoice? Ask the restaurant directly." | Under Buy Credits and on the voucher ticket |
| `staff_refund` | "Voucher purchases are not refunded. If a charge was a mistake, write to Mesita." | Where an owner would look for a voucher refund |
| `place_no_refund` | "No refunds once the place is added or the plan starts." | On what a place pays Mesita |

The guest's offer carries only the first two. A missing or bad line reads its default, so the lawyer's wording changes without a deploy. A line is one line of visible text, at most 300 characters: a save holding a control character, an invisible format character (bidi controls, zero-width characters, soft hyphen; an emoji joined with a zero-width joiner is refused), a tag character or a Hangul filler is refused with a sentence naming the code point. The admin card saves only with the stamp it loaded; without one it says to reload and sends nothing. The words that explain credits to a guest (in person only, never expire, the tip) live in `packages/place-profile/src/lib/credits-help.ts`.
