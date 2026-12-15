# Charging a guest

Every guest payment at a place is a direct charge on that place's own Stripe account, in the current payments mode. The place is the merchant of record: the money lands in its Stripe balance, and refunds and disputes come off its balance. Mesita's fee rides on the charge as Stripe's application fee, behind one switch that is off today. This file covers how a charge is made, which cards and wallets a guest can use, and how the test and live modes are chosen.

## The charge

A voucher purchase is a PaymentIntent created on the place's account with the `Stripe-Account` header (`_shared/wallet/voucher-card.ts` for a saved card, `_shared/wallet/voucher-card-steps.ts` for Apple Pay and Google Pay). A bill paid by card works the same way ([Pay bill](../pay-bill/README.md)). What the guest buys is described in [Vouchers](../vouchers/README.md) and [Bids](../bids/README.md).

**The card.** A guest's saved card lives on Mesita's platform customer and is cloned onto the place's account for the charge. `consumer-cards-list` lists the saved cards and also answers `publishable_key`, Stripe's key for this mode (or null), so the phone can ask its wallet sheet whether Apple Pay or Google Pay works on the device (`isPlatformPaySupported`) before offering it.

**Apple Pay and Google Pay.** `consumer-express-pay-setup` prepares the wallet, then `consumer-voucher-buy` charges with `express: true`. `money_config.express_wallets` narrows the wallets offered or turns them off; it is a live setting in Admin. The phone app sends `native: true`, which skips the payment method domain check a web caller needs (else `domains_inactive`): the phone's own wallet sheet needs no web domain. The flag is trusted as sent, since setup only decides whether to offer a wallet and the buy checks no domain.

**When a wallet payment ends unpaid.** On the phone, any wallet tap that ends unpaid before the settle (sheet closed, card declined, the sheet itself broken) cancels the PaymentIntent at once through `consumer-voucher-cancel`, which releases the purchase's hold on the place's capacity ([Capacity](../credit-lines/capacity.md)). Once the sheet has confirmed, a settle that gets no answer reads the purchase's status instead of reporting failure. Only a real card decline reads "declined"; an SDK or configuration error reads the generic failure line.

`consumer-voucher-cancel` cancels on Stripe first and releases the row only when Stripe says canceled, so a guest is never charged twice. A PaymentIntent that already succeeded answers `credited`; one the bank is still processing, or a purchase under review, answers 409 `in_progress`.

## Mesita's fee on the charge

Every voucher, card bill and bid charge carries Mesita's fee (5%, 5% of the card part, 10%) as `application_fee_amount` when `money_config.collect_fee` is on: Stripe sends the place the price less the fee and Mesita the fee, at the charge (Pato, 2026-12-13, MESITA-6768). The rows are marked `application_fee` before the PaymentIntent is created (`chargeFeeParams` in `_shared/wallet/fee.ts`), and a refund Mesita makes on such a charge returns the fee's share with it (`refund_application_fee`; Stripe returns it in proportion).

The switch is **off**. Mesita's platform is a US account, and Stripe refused an application fee from it on a Mexican connected account in live mode (2026-11-08). Off, no charge carries a fee and nothing bills it later; turning it on is Pato's, after a live test. Who pays Stripe's card fee is the account's `fees.payer`, set at creation ([Connect Stripe](connect-stripe.md)). The whole model is in [Mesita's fee](../pricing/mesitas-fee.md).

## The two modes

`_shared/integrations/stripe/stripe.ts` is the one Stripe client and the one place that decides the mode. There are two switches, one per universe:

- `PAYMENTS_STRIPE_MODE`: money on places' connected accounts (vouchers, bills, bids, refunds, closure refunds).
- `STRIPE_MODE`: Premier and the platform prices, on Mesita's own account ([Premier](../premier/README.md), [Pricing](../pricing/README.md)).

Anything but exactly `live` is test. Live also needs `STRIPE_ALLOW_LIVE=true`; without it the live key is refused, and a mode never falls through to the other mode's key. The keys are `STRIPE_SECRET_KEY_TEST` / `_LIVE` and `STRIPE_PUBLISHABLE_KEY_TEST` / `_LIVE` ([Operations](../operations/README.md)). Only Pato flips the switches; agents never do.

Every account row, purchase, payment, credit line and balance carries `livemode`, compared against `paymentsLivemode()`. Test rows never count in live and the reverse, so a test purchase can never use a live credit line.
