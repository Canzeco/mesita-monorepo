# Mesita's fee

Mesita takes **5% of what the guest pays: on a voucher and on an accepted bid**. A bill carries no fee: no card pays one through Mesita ([No card pays a bill](../pay-bill/paying-by-card.md), MESITA-8096). It is one rate for every sale (Pato, 2026-12-21, MESITA-7647: "the fees must always be 5%, no matter what, even on bids"). A bid's fee was 10% before; vouchers have been 5% since 2026-12-11 (MESITA-6699). The fee is taken **at the charge**, never billed later (Pato, 2026-12-13, MESITA-6768): "consumer pays via stripe connect. stripe sends the restaurant 90% and 10% to ours. then we pay the stripe fee ourselves. same for bill and vouchers." (the 90 and 10 were the bid's rate then; it is 95 and 5 now) Every charge runs on the place's own Stripe account and carries Mesita's share as Stripe's application fee, so the place receives the price less the fee at once. Premier is a separate plan for visibility and changes no fee. The rates are constants in code, not console settings. It is one system for every country.

## The model

| Sale | Mesita's fee | Taken |
| --- | --- | --- |
| Voucher (Buy Credits) | 5% of the price, never of the bonus | At the charge |
| Bill, with credits or outside Mesita | None | — |
| Accepted bid | 5% of the price, never of the bonus | At the charge |

Worked examples, in pesos:

- A MX$200 voucher: the guest pays MX$200; the place receives MX$190 now and Mesita MX$10.
- A MX$500 bill with a MX$50 tip: the guest pays MX$220 with credit and MX$330 at the table. Mesita takes nothing: the credit already paid its fee when the voucher was bought.
- A MX$2,000 accepted bid (a Big Bid): the place receives MX$1,900 now and Mesita MX$100.

## The switch that turns it on

`money_config.collect_fee` is the one switch. On, every voucher and bid charge carries its row's stored fee as `application_fee_amount`. Off, no charge carries a fee and Mesita receives nothing: nothing bills the fee later.

A [Special voucher](../vouchers/special.md) is the one exception, and it is not this fee: its charge carries Mesita's share of the sale, and follows its own switch, `money_config.collect_special_share`. `collect_fee` never touches a Special charge, and `collect_special_share` never touches any other (MESITA-7718). Both are off.

It is **off**, and only Pato turns it on, after a live-mode test. On 2026-11-08 Stripe refused an application fee from Mesita's US platform on a Mexican connected account in live mode (MESITA-6645, MESITA-6648, MESITA-6459). The code is complete and tested; flipping that switch is the step that waits for the live test.

## Who pays Stripe

Pato's model: Mesita pays Stripe's processing fee. On Stripe that is the account's `controller.fees.payer = application`, fixed when the account is created and never changeable. Today's accounts are still created with `fees.payer = account` (`controllerFees(false)` in `CONNECT_CONTROLLER`, [Connect Stripe](../stripe-connect/connect-stripe.md)): the switch to `application` waits for the test-mode probe (`deno task stripe-probe`) to pass for a Mexican account, under its own issue.

## The rates

Two constants in `_shared/wallet/money.ts`, in basis points: `MESITA_FEE_BPS_VOUCHER` (500) and `MESITA_FEE_BPS_BID` (500). They are never knobs, and both are the same number: `money.test.ts` pins each.

- `placeFeeBps` (`_shared/wallet/fee.ts`) answers the voucher constant whatever a credit line recorded. `payments-page.ts` sends the rates to Business › Payments as `fee_rates`: 5% on vouchers and bids, 0 on Pay Bill, whose row reads Free.
- `cashback_defaults` holds 500 in its one voucher fee column (`voucher_fee_bps`) under a CHECK (`cashback_defaults_fee_locked_check`). A save that names a fee number answers 400 `fee_locked`.
- Admin › Pricing shows the fee locked ("Nobody can change it").
- The public site prints no fee percentage, so it carries no twin of these constants ([Plans and prices](plans-and-prices-page.md)).

## What a row stores

Every sale stores its fee when it opens, as `application_fee_cents`, and `fee_collected` says whether its charge carried it: `application_fee` when it did, `invoice` (the column's default) when it did not. A rate that changes later never moves a row already opened.

- **A voucher.** 5% of the price (`voucherFeeCents` in `fee.ts`), on `wallet_purchases`.
- **A bill.** Nothing.
- **A bid.** 5% of the price, written by `wallet_bid_accept_open`, the SQL twin of `MESITA_FEE_BPS_BID`. A bid accepted before the rate changed keeps the 10% its row stored.

## How a charge carries it

`fee.ts` holds the rule, one for both sales:

- `chargeFeeParams` marks the rows `application_fee` **before** the PaymentIntent is created (`markPurchaseFeeAtCharge` in `purchases.ts`), then answers `application_fee_amount` = the stored fee. A mark that fails throws, so no charge with a fee exists without rows that say so.
- `chargeFollowsRows` and `intentFollowsRows`: two tries of one tap can read the switch differently. A PaymentIntent with no fee over rows marked for one is cancelled before it is confirmed; one that already took money is never cancelled, and its rows' mark is corrected back to `invoice` (`correctFeeMark`).
- Where: vouchers `voucher-card.ts` and `voucher-card-steps.ts`, bids `bid-charge.ts`.

## What a place sees

- **Switches** on Business › Payments: each row's Mesita fee from `fee_rates`, and the explanation says what the place receives now. It follows the switch (`fee_charged` on `business-payments-get`). Off, as today: "The guest pays MX$200 now. You receive all of it now, less Stripe's card fee. Mesita's 5% is not charged yet. You owe them MX$210…" On: "You receive MX$190 now, after Mesita's 5% (MX$10). Stripe's card fee is yours." (the server's split, catalog `fee_cents` / `place_cents`). The card fee words are fixed text: change them when accounts where Mesita pays Stripe exist.
- **The Bids Accept window**: "The guest pays MX$2,000. You receive MX$1,900 now, after Mesita's 5% (MX$100), before Stripe's card fee." It follows the switch: off, it says Mesita takes no fee on it ([What the place reads](../bids/mesitas-fee.md#what-the-place-reads)).
- **The fee breakdown** (`ledger` on `business-payments-get`) shows each row's Mesita fee: what its charge carried less what a refund returned, 0 on a charge that carried none ([The fee breakdown](../credits/fee-breakdown.md)).

## When the switch turns on

While `collect_fee` is off, Business says what is true today and promises nothing about later (MESITA-7359, MESITA-7613): never "no fee" for good, never the 5%. The Mesita page prints the rate where it says how Mesita earns, not where it says what a place pays ([the page](../guest-web/app-and-business.md)). The PR that turns `collect_fee` on changes these lines in the same PR:

- `apps/web-business/src/i18n/locales/ledger/en.json` and `es-MX.json`: `explainFreeTitle`, `explainFree` and `whyFree`, the fee breakdown's "Today bills and vouchers carry no Mesita fee." / "Hoy las cuentas y los vouchers no pagan comisión de Mesita."

## Refunds and disputes

Mesita makes no refunds. One the place makes on its own Stripe dashboard and a lost dispute return no fee: Stripe returns an application fee only when the platform asks, and Mesita does not. Should a person return a fee by hand in Stripe, `application_fee.refunded` reaches the platform webhook and is written as `fee_refunded_cents` (`recordFeeReturned`, `wallet_fee_returned`).

## No monthly fee

Mesita's fee is taken only on the charge. Nothing bills a place monthly, no card is kept with Mesita for fees, Business › Payments has no Mesita fee row, and an unpaid fee never pauses bids. `fee.test.ts` pins that no monthly fee function, door or job exists.
