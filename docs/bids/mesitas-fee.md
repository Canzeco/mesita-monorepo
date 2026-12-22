# Mesita's fee on bids

A bid carries the same fee as every other sale: 5% of what the guest paid, never of the bonus (Pato, 2026-12-21, MESITA-7647: "the fees must always be 5%, no matter what, even on bids"; it was 10% before, as the sale where Mesita brought the guest). It is taken **at the charge** (Pato, 2026-12-13, MESITA-6768): the guest's card is charged on the place's own Stripe account, Stripe sends the place 95% and Mesita 5%, and Mesita pays the card fee. Nothing is billed later. Vouchers and card bills follow the same rule at the same rate; the fee model for every sale is [Pricing › Mesita's fee](../pricing/mesitas-fee.md).

## At Accept

`wallet_bid_accept_open` writes `application_fee_cents` = floor(price × 5%) on the purchase row (`bidPlaceCents` is the place's share). `chargeBidPurchase` (`_shared/wallet/bid-charge.ts`) then charges the guest's saved card through `chargeFeeParams` (`fee.ts`): with `money_config.collect_fee` on, the row is marked `fee_collected = application_fee` before the PaymentIntent exists and the PaymentIntent carries `application_fee_amount` = the stored fee. Example: a Big Bid of MX$2,000 accepted leaves MX$1,900 on the place's Stripe account and MX$100 with Mesita; a Small Bid of MX$200 leaves MX$190 and MX$10. A bid accepted before the rate changed keeps the 10% its row stored.

## What the place reads

The Business bid pages, web and phone, show the place what it will really get and never compute the fee themselves (MESITA-7595). `business-bid-list` reads `money_config.collect_fee` and answers each bid's `fee_cents` and `place_cents` as the charge will carry them (`placeBidSplit` in `_shared/wallet/bids.ts`):

- **Fee on:** `fee_cents` = floor(price × 5%), `place_cents` the rest. The Accept window: "The guest pays MX$2,000. You receive MX$1,900 now, after Mesita's 5% (MX$100), before Stripe's card fee." The live bid's figure reads "after Mesita's 5%, before Stripe's card fee". No estimate of Stripe's fee is computed.
- **Fee off (today):** `fee_cents` 0, `place_cents` the whole price. The Accept window: "The guest pays MX$2,000. You receive MX$2,000 now: Mesita takes no fee on it. Stripe's card fee is yours." The figure reads "no Mesita fee".
- **A bid the place won** reads its own charge, whatever the switch says now: the stored `application_fee_cents` when the purchase row is marked `fee_collected = application_fee`, else none. The four numbers' "You received" sums the same way.

The apps choose the sentence by `fee_cents` (above 0, the 5% line; 0, the no-fee line). Then the owe line: "You owe MX$3,200 in food, products or services: MX$2,000 now and the MX$1,200 bonus in 3 hours. This cannot be undone."

## The switch

`money_config.collect_fee` is the one switch for every Mesita fee, and it is **off**: Stripe refused an application fee from Mesita's US platform on a Mexican account in live mode (2026-11-08, MESITA-6645). Off, the bid's charge carries no fee and the place keeps the whole price; nothing bills the 5% later. Only Pato turns it on, after a live-mode test.

Mesita paying Stripe's card fee needs the place's account created with `fees.payer = application`; today's accounts are created with the place paying, until the fee-payer probe passes ([Connect Stripe](../stripe-connect/connect-stripe.md)).

## Refunds

Mesita makes no refunds. A refund the place makes on its own Stripe dashboard and a lost dispute return none of the fee ([When Stripe reports a refund](../disputes-and-refunds/refunds.md)). Should a person return a fee by hand in Stripe, the webhook writes it as `fee_refunded_cents`.

## No monthly fee

The 5% is taken on the charge and nowhere else. No card is kept with Mesita for fees, nothing is billed monthly, `wallet_bid_open` checks no fee, and the place screen never hides Bid Credits for one.

Tests: `bid-charge.test.ts` (the 5% on the charge with collection on, none off), `money.test.ts` (the rate), `bids.test.sql` (the row `wallet_bid_accept_open` writes), `bids.test.ts` (the place's share and "You received" with the fee on and off, and a won bid reading its own charge), `fee.test.ts` (no monthly fee function, door or job exists).
