# Negative Stripe balances

A refund or a lost card dispute comes off the place's own Stripe balance, so a place that has already paid out what it sold can go below zero, and a closing place has no new sales to fill it. Because Mesita creates every place's account with `losses.payments = stripe`, that shortfall is the place's debt to Stripe, and if the place never repays it, Stripe's loss, not Mesita's. The [refund ticket](refund-ticket.md) never touches this balance: it is paid by bank transfer.

## The account Mesita creates

`business-payment-onboarding-start` creates every place's account with `CONNECT_CONTROLLER` (`_shared/business/payments-connect.ts`): an Express dashboard, `fees.payer = account`, `losses.payments = stripe`, `requirement_collection = stripe`. The fallback with no dashboard changes only the dashboard; `losses.payments` is `stripe` on both paths ([Connect Stripe](../stripe-connect/connect-stripe.md)). Referral partners' accounts (`_shared/partners/connect.ts`) use `losses.payments = application` and are not part of this.

## Stripe's rule

Stripe allocates a refund to the account the charge was made on, nets negative transactions against the account's future payments when it can, and decides who covers a balance still negative by `controller.losses.payments`:

- `stripe`: "Stripe is liable when this account can't pay back negative balances resulting from payments".
- `application` would make Mesita's platform liable, through a `connect_reserved` reserve on the platform balance and, after 180 days negative, a `connect_collection_transfer` out of it.

Sources: [Migrate to controller properties](https://docs.stripe.com/connect/migrate-to-controller-properties) (the `controller.losses.payments` row) and [Connect account balances](https://docs.stripe.com/connect/account-balances) ("Accounting for negative balances", "Understand connected reserve balances").

## What it means for a closing place

The place owes the shortfall to Stripe. Stripe takes it from the place's next payments and, where the bank supports it, debits the place's bank account. Stripe's automatic bank debit covers Australia, Canada, SEPA countries including the UK, New Zealand and the US; Mexico is not on that list, so for a Mexican place Stripe recovers only from future payments, and if none come the loss is Stripe's. Mesita's platform balance is neither reserved nor debited. What the place owes its guests is separate, and its refund ticket asks for it.

## Not confirmed on Stripe

No account row stores its controller (`place_payment_accounts` keeps charges, payouts and requirements only), so this reading is from the code and Stripe's docs. To confirm, read one place account in each mode (`GET /v1/accounts/{id}`, `controller.losses.payments`) in the Stripe Dashboard or the API. Agents never write to live Stripe.
