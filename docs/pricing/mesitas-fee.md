# Mesita's fee

Mesita takes **5% of what the guest pays on a voucher and on a bill paid by card through Mesita**, and **10% of what the guest paid on an accepted bid**, the one sale where Mesita brought the guest (Pato, 2026-12-11, MESITA-6699, MESITA-6725). The fee is taken **at the charge**, never billed later (Pato, 2026-12-13, MESITA-6768): "consumer pays via stripe connect. stripe sends the restaurant 90% and 10% to ours. then we pay the stripe fee ourselves. same for bill and vouchers." Every charge runs on the place's own Stripe account and carries Mesita's share as Stripe's application fee, so the place receives the price less the fee at once. Premier is a separate plan for visibility and changes no fee. The rates are constants in code, not console settings. It is one system for every country.

## The model

| Sale | Mesita's fee | Taken |
| --- | --- | --- |
| Voucher (Buy Credits) | 5% of the price, never of the bonus | At the charge |
| Bill paid by card through Mesita | 5% of the card part of the bill, never of the tip | At the charge |
| Bill paid with credit or at the table | None | — |
| Accepted bid | 10% of the price, never of the bonus | At the charge |

Worked examples, in pesos:

- A MX$200 voucher: the guest pays MX$200; the place receives MX$190 now and Mesita MX$10.
- A MX$500 bill: the guest pays MX$220 with credit and MX$280 plus a MX$50 tip by card. The card charge is MX$330; Mesita's fee is MX$14, 5% of the MX$280, so the place receives MX$316. The credit part already paid its fee when the voucher was bought.
- A MX$1,000 accepted bid: the place receives MX$900 now and Mesita MX$100.

## The switch that turns it on

`money_config.collect_fee` is the one switch. On, every voucher, card bill and bid charge carries its row's stored fee as `application_fee_amount`. Off, no charge carries a fee and Mesita receives nothing: nothing bills the fee later.

It is **off**, and only Pato turns it on, after a live-mode test. On 2026-11-08 Stripe refused an application fee from Mesita's US platform on a Mexican connected account in live mode (MESITA-6645, MESITA-6648, MESITA-6459). The code is complete and tested; flipping that switch is the step that waits for the live test.

## Who pays Stripe

Pato's model: Mesita pays Stripe's processing fee. On Stripe that is the account's `controller.fees.payer = application`, fixed when the account is created and never changeable. Today's accounts are still created with `fees.payer = account` (`controllerFees(false)` in `CONNECT_CONTROLLER`, [Connect Stripe](../stripe-connect/connect-stripe.md)): the switch to `application` waits for the test-mode probe (`deno task stripe-probe`) to pass for a Mexican account, under its own issue.

## The rates

Three constants in `_shared/wallet/money.ts`, in basis points: `MESITA_FEE_BPS_VOUCHER` (500), `MESITA_FEE_BPS_BILL` (500) and `MESITA_FEE_BPS_BID` (1000). They are never knobs.

- `placeFeeBps` (`_shared/wallet/fee.ts`) answers the voucher constant whatever a credit line recorded. `payments-page.ts` sends the three rates to Business › Payments as `fee_rates`, so Switches reads 5% · 5% · 10%.
- `cashback_defaults` holds 500 in its three voucher fee columns under a CHECK (`cashback_defaults_fee_locked_check`). A save that names a fee number answers 400 `fee_locked`.
- Admin › Payments shows the fee locked ("Nobody can change it").
- The public site's twins are `VOUCHER_FEE_BPS`, `BILL_FEE_BPS` and `BID_FEE_BPS` in `apps/web-landing/src/lib/platform-prices.ts`. Its test fails when they disagree with the server ([Plans and prices](plans-and-prices-page.md)).

## What a row stores

Every sale stores its fee when it opens, as `application_fee_cents`, and `fee_collected` says whether its charge carried it: `application_fee` when it did, `invoice` (the column's default) when it did not. A rate that changes later never moves a row already opened.

- **A voucher.** 5% of the price (`voucherFeeCents` in `fee.ts`), on `wallet_purchases`.
- **A card bill.** 5% of the card part of the bill, never the tip or the credit part, on the bill's `wallet_payments` row, written by `pay_bill_accept_card`, the SQL twin of `MESITA_FEE_BPS_BILL`. A bill paid with credit or at the table opens no card row, so it carries nothing.
- **A bid.** 10% of the price, written by `wallet_bid_accept_open`, the SQL twin of `MESITA_FEE_BPS_BID`.

## How a charge carries it

`fee.ts` holds the rule, one for all three sales:

- `chargeFeeParams` marks the rows `application_fee` **before** the PaymentIntent is created (voucher and bid: `markPurchaseFeeAtCharge` in `purchases.ts`; card bill: `markBillCardFeeAtCharge` in `bills/pay.ts`), then answers `application_fee_amount` = the stored fee. A mark that fails throws, so no charge with a fee exists without rows that say so.
- `chargeFollowsRows` and `intentFollowsRows`: two tries of one tap can read the switch differently. A PaymentIntent with no fee over rows marked for one is cancelled before it is confirmed; one that already took money is never cancelled, and its rows' mark is corrected back to `invoice` (`correctFeeMark`).
- Where: vouchers `voucher-card.ts`, bids `bid-charge.ts`, card bills `bills/bill-card.ts`.

## What a place sees

- **Switches** on Business › Payments: each row's Mesita fee from `fee_rates`, and the explanation says what the place receives now: "The guest pays MX$200 now. You receive MX$190 now, after Mesita's 5% (MX$10). Mesita pays the card fee. You owe them MX$220…" (the server's split, catalog `fee_cents` / `place_cents`).
- **The Bids Accept window**: "The guest pays MX$1,000. You receive MX$900 now, after Mesita's 10% (MX$100). Mesita pays the card fee."
- **The fee breakdown** (`ledger` on `business-payments-get`) shows each row's Mesita fee: what its charge carried less what a refund returned, 0 on a charge that carried none ([The fee breakdown](../credits/fee-breakdown.md)).

## Refunds and disputes

A refund Mesita makes of a charge that carried the fee asks Stripe to return the fee's share with the money (`refund_application_fee`), so a full refund returns Mesita's fee too, on vouchers, card bills and bids alike (`refundPurchase`, `refundPayment` in `money-admin.ts`). What Stripe returned is read back from the ApplicationFee and written as `fee_refunded_cents` (`recordFeeReturned`, `wallet_fee_returned`); a failed read is a Money issues finding ([Money issues](../disputes-and-refunds/money-issues.md)). A refund the place makes on its own Stripe dashboard and a lost dispute return no fee: Stripe returns an application fee only when the platform asks.

## What went

The monthly fee charge of MESITA-6648 and MESITA-6725 (the `cron-bid-fee-charge` function and its `charge-bid-fees` job, the `business-fee-card-setup` and `business-fee-card-sync` doors, the Mesita fee row on Business › Payments, the bid pause on an unpaid fee and the `bid_fee_charge` flag) was removed by MESITA-6768. Its tables (`place_bid_fee_charges`, `place_bid_fee_lines`, `place_fee_payment_lines`, `place_fee_cards`) and SQL functions (`place_bid_fee_statement_open`, `place_bid_fee_due`, `place_bid_fee_summary`, `place_bid_fee_owed`, `place_fee_payment_owed`, `place_fee_purchase_billable`, `place_fee_payment_billable`, `mesita_fee_since`) were dropped by MESITA-6815 once that deploy was live; the tables held no rows.
