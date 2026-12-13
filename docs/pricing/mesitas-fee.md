# Mesita's fee

Mesita takes **5% of what the guest pays on a voucher and on a bill paid by card through Mesita**, and **10% of what the guest paid on an accepted bid**, the one sale where Mesita brought the guest (Pato, 2026-12-11, MESITA-6699, MESITA-6725). The restaurant is the merchant of record: every charge runs on the place's own Stripe account and the place pays Stripe's card fee. Premier is a separate plan for visibility and changes no fee. The rates are constants in code, not console settings. No guest charge carries Mesita's fee: every fee is owed on the row and collected once a month from the card the place keeps with Mesita. It is one system for every country.

## The model

| Sale | Mesita's fee | Collected |
| --- | --- | --- |
| Voucher (Buy Credits) | 5% of the price, never of the bonus | Monthly, from the place's card |
| Bill paid by card through Mesita | 5% of the card part of the bill, never of the tip | Monthly, from the place's card |
| Bill paid with credit or at the table | None | — |
| Accepted bid | 10% of the price, never of the bonus | Monthly, from the place's card |

All three are collected by [the monthly fee charge](bid-fee-charge.md).

Worked examples, in pesos:

- A MX$200 voucher: the place receives MX$200 at the charge, less Stripe's fee, and owes Mesita MX$10.
- A MX$500 bill: the guest pays MX$220 with credit and MX$280 plus a MX$50 tip by card. Mesita's fee is MX$14, 5% of the MX$280. The credit part already paid its fee when the voucher was bought.
- A MX$1,000 accepted bid: the place receives MX$1,000 at the charge and owes Mesita MX$100.

## The rates

Three constants in `_shared/wallet/money.ts`, in basis points: `MESITA_FEE_BPS_VOUCHER` (500), `MESITA_FEE_BPS_BILL` (500) and `MESITA_FEE_BPS_BID` (1000). They are never knobs. A fourth, `MESITA_FEE_SINCE` (2026-12-13 00:00 UTC), is the moment the 5% began.

- `placeFeeBps` (`_shared/wallet/fee.ts`) answers the voucher constant whatever a credit line recorded. `payments-page.ts` sends the three rates to Business › Payments as `fee_rates`, so Switches reads 5% · 5% · 10%.
- `cashback_defaults` holds 500 in its three voucher fee columns under a CHECK (`cashback_defaults_fee_locked_check`). A save that names a fee number answers 400 `fee_locked`.
- Admin › Pricing shows the fee locked ("Nobody can change it").
- The public site's twins are `VOUCHER_FEE_BPS`, `BILL_FEE_BPS` and `BID_FEE_BPS` in `apps/web-landing/src/lib/platform-prices.ts`. Its test fails when they disagree with the server ([Plans and prices](plans-and-prices-page.md)).

## What a row stores

Every sale stores its fee when it opens, as `application_fee_cents`, and keeps `fee_collected = invoice`: the fee is owed, not taken. A rate that changes later never moves a row already opened.

- **A voucher.** 5% of the price (`voucherFeeCents` in `fee.ts`), on `wallet_purchases`.
- **A card bill.** 5% of the card part of the bill, never the tip or the credit part, on the bill's `wallet_payments` row. It is written by `pay_bill_accept_card`, the SQL twin of `MESITA_FEE_BPS_BILL`. A bill paid with credit or at the table opens no card row, so it owes nothing.
- **A bid.** 10% of the price, written by `wallet_bid_accept_open`, the SQL twin of `MESITA_FEE_BPS_BID`.

The monthly statement bills a voucher or card bill row only when it was opened at or after `MESITA_FEE_SINCE` (SQL `mesita_fee_since()`). Rows from before MESITA-6645 stored 5% under a fee nobody billed, and rows from MESITA-6645 until this change stored 0. Bids are billed whenever paid.

## Why no charge carries the fee

Pato chose one system for every country (2026-12-11): every Mesita fee is billed monthly to the place's card, for US and Mexican places alike. No charge carries an application fee and there is no country-specific path. Stripe also refuses an application fee from Mesita's US platform on a Mexican connected account. So:

- `money_config.collect_fee`, the switch that would make a voucher charge carry its stored fee as Stripe's application fee, is off and stays off.
- Its machinery stays wired: the fee mark is written before the charge, and every settle (`correctFeeMark` in `_shared/wallet/purchase-pi.ts`) sets the mark back to `invoice` over a charge that took no fee.
- The monthly charge collects every fee instead.

## The module

`_shared/wallet/fee.ts` holds the rule: `saleSplit` (what each side gets), `voucherFeeCents`, `placeFeeBps`, and `FEE_PAYER` (`account`: the place pays Stripe). Connect accounts are created with `controllerFees(false)` (`fees.payer = account`), which can never change on an existing account ([Connect Stripe](../stripe-connect/connect-stripe.md)).

## What a place sees

- **Switches** on Business › Payments shows the three rates from `fee_rates`.
- **The fee breakdown** (`ledger` on `business-payments-get`) shows each row's Mesita fee: the stored fee less what a refund returned, for every bid and for every voucher or card bill opened since `MESITA_FEE_SINCE` ([The fee breakdown](../credits/fee-breakdown.md)).
- **The Mesita fee row** on Payments shows what is owed in total, the card and the last payment ([The monthly fee charge](bid-fee-charge.md)).

## Refunds and disputes

A refund comes wholly off the place's Stripe balance, and Stripe's fee is not returned. Mesita's fee follows refunds: a row owes its fee less the share refunded, so a full refund or a lost dispute owes nothing. A refund after a month's charge was cut does not lower that charge.

No charge carries an application fee, so none is returned. The fee readers stay wired for the case that one did: `fee_refunded_cents` is what Stripe says it returned (`wallet_fee_returned`), read after `charge.refunded`, a lost dispute, Mesita's own refund, and `application_fee.refunded` on `webhook-stripe-platform-event`. A failed read becomes a Money issues finding through `wallet_note_finding()` ([Money issues](../disputes-and-refunds/money-issues.md)).
