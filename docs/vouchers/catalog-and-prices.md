# Catalog and prices

Every place sells the same three vouchers at the same prices and bonuses; only the switches are the place's. The prices and bonuses live in one configuration row Mesita edits on Admin › Pricing, and the code holds the seed and the fallback. This file is the catalog, where its numbers live, how they change, and the checkout lines printed with them.

## The three vouchers

| Size | Key | Guest pays | Bonus | Guest gets | Per basket |
| --- | --- | --- | --- | --- | --- |
| Small | `voucher_200` | MX$200 · US$10 · CA$10 | +5% | MX$210 | up to 5 |
| Medium | `voucher_1000` | MX$500 · US$25 · CA$25 | +10% | MX$550 | up to 5 |
| Big | `voucher_5000` | MX$2,000 · US$100 · CA$100 | +20% | MX$2,400 | up to 5 |

Pato set this ladder on 2026-12-27 (MESITA-8088); the server sells it since MESITA-8092. The guest and Business screens draw all three since MESITA-8093; a phone draws them from its next build.

- **Small** is a cheap first try. Its bonus lands three hours later, so it is spent on a return visit.
- **Medium** sells again, at a new price (it was MX$1,000 and off sale from MESITA-6667). A place's Medium switch started where its Small switch was, and a new place's setup turns Small and Medium on.
- **Big** is the default pick on the Offers page and the voucher a place card previews. A guest who wants more buys again.
- **3-D Secure.** A charge asks the bank for it when the basket holds a Big, or when the basket's total reaches Big's price: five Smalls and five Mediums are MX$3,500 (`threeDSecureFor` in `_shared/wallet/voucher-card-gates.ts`). The guest web asks on every charge, and so does the app in a browser, which sends `browser: true` (`browserGate`, MESITA-8140).
- **The keys keep older amounts in their names** (a renamed key resets live configuration). Every surface reads the size and price from the catalog, never the number in a key's name (`VOUCHER_SIZES` in `_shared/wallet/money.ts`).
- **No voucher's bonus sits above a bid's** (+30% on a Small Bid, +40% on a Big Bid, [Bids](../bids/README.md)): buying at once never pays more than waiting on a bid. Mesita's package holds this, at +5%, +10% and +20%. The package's ceiling does not: it still allows +50%, the number the Partner agreement print, so a voucher bonus above +30% is refused by nobody and must not be set (MESITA-7787).
- **The bonus is delayed and is the only reward**: no bill earns credit back ([Vocabulary › Money](../vocabulary/money.md)).
- **The place's balance limit caps the total.** Each voucher draws its face value on it; when the cheapest no longer fits, the place reads "Sold out" ([Balance limit › Capacity](../credit-lines/capacity.md)).
- **Currencies.** Vouchers sell in MXN, USD and CAD only (`VOUCHER_CURRENCY_LIST`), each place in its own currency. A place in another currency sells none.

## Where the numbers live

- **The package row**, `cashback_defaults` (one row), holds each voucher's price typed per currency (`voucher_prices_cents`: `{mxn|usd|cad: {voucher_200, voucher_1000, voucher_5000}}`) and each bonus in basis points (`small_bonus_bps`, `medium_bonus_bps`, `big_bonus_bps`). The bonus amount is worked out from the percent. A currency with no valid typed row falls back: Small and Big to a base times a multiplier (`voucher_base_cents`, `small_price_mult`, `big_price_mult`), Medium to the code's own price held between the two. `medium_price_mult` prices nothing: MX$500 is 2.5 times Small and the column holds whole numbers, so it stays 5 only for the ladder CHECK.
- **The code is only the seed and the fallback**: `VOUCHER_CATALOG`, `OFFER_PACKAGE` and `VOUCHER_PRICE_CENTS` in `_shared/wallet/money.ts`, used when the row or a number is missing.
- **Read fresh on every offer and every buy** (`readVoucherPrices`, `readCashbackRates` in `_shared/wallet/cashback.ts`). A stored purchase keeps its own price, bonus and fee, so a change never moves a voucher already bought.
- **Limits a price obeys**, held twice (TypeScript in `money.ts` and CHECKs on the row): at least Stripe's minimum charge in its currency (`MIN_CHARGE_CENTS`), at most 999,999.99 (Stripe's ceiling, `VOUCHER_PRICE_MAX_CENTS`), and Small ≤ Medium ≤ Big; each bonus between 0 and +50%, Small ≤ Medium ≤ Big.
- **A price that moved while the guest looked** is refused at the buy door with 409 `price_changed` and the current lines: every basket line carries `expected_cents` (the price and credit the guest saw), and a line that differs is never charged.
- **Which currencies sell stays in code.** Mesita's fee is not here: it is a constant, 5% on vouchers ([Pricing › Mesita's fee](../pricing/mesitas-fee.md)).

## Changing prices and bonuses

Prices and bonuses are edited in the price boxes of **Admin › Pricing** (`/payments`). Each of the three voucher boxes (Small, Medium, Big) saves its price per currency and its bonus percent through `admin-pricing-save`. A save never moves a voucher it did not name: a price or bonus that would cross its neighbour's is refused with the ladder's sentence. `admin-pricing-get` answers one stamp for the vouchers (`voucher_stamp`) and one for the place and Premier prices (`platform_stamp`); a save must send its section's stamp back, and a missing or stale stamp answers 409 `config_conflict` and writes nothing, so two admins never overwrite each other. Each save judges the whole section first (`voucherPricesRuleBroken`, `packageRuleBroken`), then writes one UPDATE conditional on the read's `updated_at`.

The same page keeps the rest of the money configuration: the money switches (the buying pause, the express wallets, the pay window, Pay Bill's grace times), voucher sales, the Pay Bill offer stats and Money issues. A save that turns the buying pause on or off, or switches off the last express wallet, asks first. [Admins › Configurations](../admins/configurations.md).

Until a place sells, the numbers are a guess: Admin › Pricing shows what sells and changes it without code.

## Off sale and retired keys

- **No voucher is off sale.** `OFF_SALE_VOUCHERS` (`_shared/wallet/money-state.ts`, byte-identical in `packages/place-profile/src/money-state.ts`) is empty and stays as the one place a voucher is taken off sale: a key in it is in no list and no preview, the buy door refuses it whatever a stored switch says, and `business-payment-set` only turns it Off.
- **The ranking counts Small and Big only.** `place_payment_points` (the ranking's commerce points) gives Medium no point.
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
