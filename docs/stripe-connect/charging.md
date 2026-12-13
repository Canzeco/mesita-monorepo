# Charging a guest

Every guest payment at a place is a direct charge on that place's own Stripe account, in the current payments mode. The place is the merchant of record: the money lands in its Stripe balance, it pays Stripe's fee, and refunds and disputes come off its balance. Mesita's platform carries no application fee on any charge. This file covers how a charge is made, which cards and wallets a guest can use, and how the test and live modes are chosen.

## The charge

A voucher purchase is a PaymentIntent created on the place's account with the `Stripe-Account` header (`_shared/wallet/voucher-card.ts`). A bill paid by card works the same way ([Pay bill](../pay-bill/README.md)). What the guest buys is described in [Vouchers](../vouchers/README.md) and [Bids](../bids/README.md).

**The card.** A guest's saved card lives on Mesita's platform customer and is cloned onto the place's account for the charge. `consumer-cards-list` lists the saved cards and also answers `publishable_key`, Stripe's key for this mode (or null), so the phone can ask its wallet sheet whether Apple Pay or Google Pay works on the device (`isPlatformPaySupported`) before offering it.

**Apple Pay and Google Pay.** `consumer-express-pay-setup` prepares the wallet, then `consumer-voucher-buy` charges with `express: true`. `money_config.express_wallets` narrows the wallets offered or turns them off; it is a live setting in Admin. The phone app sends `native: true`, which skips the payment method domain check a web caller needs (else `domains_inactive`): the phone's own wallet sheet needs no web domain. The flag is trusted as sent, since setup only decides whether to offer a wallet and the buy checks no domain.

**When a wallet payment ends unpaid.** On the phone, any wallet tap that ends unpaid before the settle (sheet closed, card declined, the sheet itself broken) cancels the PaymentIntent at once through `consumer-voucher-cancel`, which releases the purchase's hold on the place's capacity ([Capacity](../credit-lines/capacity.md)). Once the sheet has confirmed, a settle that gets no answer reads the purchase's status instead of reporting failure. Only a real card decline reads "declined"; an SDK or configuration error reads the generic failure line.

`consumer-voucher-cancel` cancels on Stripe first and releases the row only when Stripe says canceled, so a guest is never charged twice. A PaymentIntent that already succeeded answers `credited`; one the bank is still processing, or a purchase under review, answers 409 `in_progress`.

## Mesita's fee is never on the charge

Mesita's platform is a US account, and Stripe refuses an application fee from a US platform on a Mexican connected account. So no charge carries Mesita's fee, and by Pato's choice (one system for every country, MESITA-6699) none ever does: the 5% on vouchers and card bills and the 10% on accepted bids are charged to the place monthly on Mesita's own account. The whole model is in [Mesita's fee](../pricing/mesitas-fee.md).

## The two modes

`_shared/integrations/stripe/stripe.ts` is the one Stripe client and the one place that decides the mode. There are two switches, one per universe:

- `PAYMENTS_STRIPE_MODE`: money on places' connected accounts (vouchers, bills, bids, refunds, closure refunds).
- `STRIPE_MODE`: Premier and the platform prices, on Mesita's own account ([Premier](../premier/README.md), [Pricing](../pricing/README.md)).

Anything but exactly `live` is test. Live also needs `STRIPE_ALLOW_LIVE=true`; without it the live key is refused, and a mode never falls through to the other mode's key. The keys are `STRIPE_SECRET_KEY_TEST` / `_LIVE` and `STRIPE_PUBLISHABLE_KEY_TEST` / `_LIVE` ([Operations](../operations/README.md)). Only Pato flips the switches; agents never do.

Every account row, purchase, payment, credit line and balance carries `livemode`, compared against `paymentsLivemode()`. Test rows never count in live and the reverse, so a test purchase can never use a live credit line.
