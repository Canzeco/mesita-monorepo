# Mesita's 10% fee on bids

A bid is the sale where Mesita brought the guest, so it carries Mesita's highest fee: 10% of what the guest paid, never of the bonus. It is taken **at the charge** (Pato, 2026-12-13, MESITA-6768): the guest's card is charged on the place's own Stripe account, Stripe sends the place 90% and Mesita 10%, and Mesita pays the card fee. Nothing is billed later. Vouchers and card bills follow the same rule at 5%; the fee model for every sale is [Pricing › Mesita's fee](../pricing/mesitas-fee.md).

## At Accept

`wallet_bid_accept_open` writes `application_fee_cents` = floor(price × 10%) on the purchase row (`bidPlaceCents` is the place's share). `chargeBidPurchase` (`_shared/wallet/bid-charge.ts`) then charges the guest's saved card through `chargeFeeParams` (`fee.ts`): with `money_config.collect_fee` on, the row is marked `fee_collected = application_fee` before the PaymentIntent exists and the PaymentIntent carries `application_fee_amount` = the stored fee. Example: MX$1,000 accepted leaves MX$900 on the place's Stripe account and MX$100 with Mesita.

The Accept window says it in one sentence: "The guest pays MX$1,000. You receive MX$900 now, after Mesita's 10% (MX$100). Mesita pays the card fee. You owe MX$1,410 in food from your menu: MX$1,000 now and the MX$410 bonus in 1 hour. This cannot be undone." `business-bid-list` answers `place_cents` and `fee_cents` for it.

## The switch

`money_config.collect_fee` is the one switch for every Mesita fee, and it is **off**: Stripe refused an application fee from Mesita's US platform on a Mexican account in live mode (2026-11-08, MESITA-6645). Off, the bid's charge carries no fee and the place keeps the whole price; nothing bills the 10% later. Only Pato turns it on, after a live-mode test.

Mesita paying Stripe's card fee needs the place's account created with `fees.payer = application`; today's accounts are created with the place paying, until the fee-payer probe passes ([Connect Stripe](../stripe-connect/connect-stripe.md)).

## Refunds

A full refund Mesita makes returns the 10% too (`refund_application_fee` on a marked row, `refundPurchase`); a partial refund returns Stripe's proportional share. What Stripe returned is written as `fee_refunded_cents`. A refund the place makes on its own Stripe dashboard and a lost dispute return no fee.

## What went

Until MESITA-6768 the 10% was owed and charged once a month to a card the place kept with Mesita (`cron-bid-fee-charge`, `business-fee-card-setup`, `business-fee-card-sync`, the `bid_fee_charge` flag), and an unpaid charge paused the place's bids. All of it is gone: `wallet_bid_open` no longer checks a fee, and the place screen no longer hides Bid Credits for one. The monthly tables keep their history until a later migration drops them.

Tests: `bid-charge.test.ts` (the 10% on the charge with collection on, none off), `money-admin.test.ts` (a full refund returns it), `fee.test.ts` (the monthly path stays gone).
