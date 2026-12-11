# Mesita's fee

Mesita takes **0% on vouchers and on bills**, and **10% of what the guest paid on an accepted bid**, the one sale where Mesita brought the guest. The restaurant is the merchant of record: every charge runs on the place's own Stripe account and the place pays Stripe's card fee. Premier is a separate plan for visibility and changes no fee. The rates are constants in code, not console settings, and no charge ever carries Mesita's fee: the bid fee is owed and collected once a month.

## The model

| Sale | Mesita's fee | Collected |
| --- | --- | --- |
| Voucher (Buy Credits) | 0% | — |
| Bill paid through Mesita | 0% | — |
| Accepted bid | 10% of the price | Monthly, from the place's card ([The monthly bid fee charge](bid-fee-charge.md)) |

On a MX$1,000 accepted bid the place keeps the MX$1,000 at the charge, less Stripe's fee, and owes Mesita MX$100. On a MX$1,000 voucher it owes Mesita nothing. The fee is always on the price, never on the bonus.

## The rates

Two constants in `_shared/wallet/money.ts`: `MESITA_FEE_BPS_VOUCHER` (0) and `MESITA_FEE_BPS_BID` (1000, in basis points). They are never knobs.

- `placeFeeBps` (`_shared/wallet/fee.ts`) answers the voucher constant whatever a credit line recorded, and `payments-page.ts` passes that number to Business › Payments, so a line signed when another fee was recorded still shows no fee.
- `cashback_defaults` holds 0 in its three voucher fee columns under a CHECK (`cashback_defaults_fee_locked_check`); a save that names a fee number answers 400 `fee_locked`.
- Admin › Pricing shows the fee locked ("Nobody can change it").
- The public site's twins are `VOUCHER_FEE_BPS` and `BID_FEE_BPS` in `apps/web-landing/src/lib/platform-prices.ts`; its test fails when they disagree with the server ([Plans and prices](plans-and-prices-page.md)).

## What a row stores

Every purchase stores `application_fee_cents = floor(price × rate / 10000)` when it opens, on the price only: 0 on a voucher (`voucherFeeCents` in `fee.ts`), 10% on a bid (`wallet_bid_accept_open`, the SQL twin of `MESITA_FEE_BPS_BID`). A rate that changes later never moves a row already opened. A bid row keeps `fee_collected = invoice`: the fee is owed, not taken.

## Why no charge carries the fee

Mesita's platform is a US Stripe account and the places' accounts are Mexican. Stripe refuses an application fee from a US platform on a Mexican connected account ("Stripe doesn't currently support application fees for platforms in US with connected accounts in MX"). So:

- `money_config.collect_fee`, the switch that would make a charge carry its stored fee as Stripe's application fee, is off and stays off.
- Its machinery stays wired: the fee mark is written before the charge, and every settle (`correctFeeMark` in `_shared/wallet/purchase-pi.ts`) sets the mark back to `invoice` over a charge that took no fee.
- The monthly charge collects the bid fee instead.

## The module

`_shared/wallet/fee.ts` holds the rule: `saleSplit` (what each side gets), `voucherFeeCents`, `placeFeeBps`, and `FEE_PAYER` (`account`: the place pays Stripe). Connect accounts are created with `controllerFees(false)` (`fees.payer = account`), which can never change on an existing account ([Connect Stripe](../stripe-connect/connect-stripe.md)).

## Refunds and disputes

A refund comes wholly off the place's Stripe balance, and Stripe's fee is not returned. No charge carries an application fee, so none is returned. The fee readers stay wired for the case that one did: `fee_refunded_cents` is what Stripe says it returned (`wallet_fee_returned`), read after `charge.refunded`, a lost dispute, Mesita's own refund, and `application_fee.refunded` on `webhook-stripe-platform-event`. A failed read becomes a Money issues finding through `wallet_note_finding()` ([Money issues](../disputes-and-refunds/money-issues.md)).

A bid's monthly fee follows refunds: a fully refunded bid or a lost dispute owes nothing ([The monthly bid fee charge](bid-fee-charge.md)).
