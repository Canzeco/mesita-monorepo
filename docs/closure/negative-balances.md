# Negative Stripe balances

Closure refunds come off the place's own Stripe balance, so a place that has already paid out what it sold can be taken below zero by them. Because Mesita creates every place's account with `losses.payments = stripe`, that shortfall is the place's debt to Stripe, and if the place never repays it, Stripe's loss, not Mesita's. Mesita still owes its guests what the closure refund promises. What Mesita does when a refund cannot go through for lack of funds is an open question for Pato; until he decides, staff leave it to Stripe.

## The account Mesita creates

`business-payment-onboarding-start` creates every place's account with `CONNECT_CONTROLLER` (`_shared/business/payments-connect.ts`): an Express dashboard, `fees.payer = account`, `losses.payments = stripe`, `requirement_collection = stripe`. The fallback with no dashboard changes only the dashboard; `losses.payments` is `stripe` on both paths ([Connect Stripe](../stripe-connect/connect-stripe.md)). Referral partners' accounts (`_shared/partners/connect.ts`) use `losses.payments = application` and are not part of this.

## Stripe's rule

Stripe allocates a refund to the account the charge was made on, nets negative transactions against the account's future payments when it can, and decides who covers a balance still negative by `controller.losses.payments`:

- `stripe`: "Stripe is liable when this account can't pay back negative balances resulting from payments".
- `application` would make Mesita's platform liable, through a `connect_reserved` reserve on the platform balance and, after 180 days negative, a `connect_collection_transfer` out of it.

Sources: [Migrate to controller properties](https://docs.stripe.com/connect/migrate-to-controller-properties) (the `controller.losses.payments` row) and [Connect account balances](https://docs.stripe.com/connect/account-balances) ("Accounting for negative balances", "Understand connected reserve balances").

## What it means for a closing place

The place owes the shortfall to Stripe. Stripe takes it from the place's next payments and, where the bank supports it, debits the place's bank account. Stripe's automatic bank debit covers Australia, Canada, SEPA countries including the UK, New Zealand and the US; Mexico is not on that list, so for a Mexican place Stripe recovers only from future payments, and if none come the loss is Stripe's. Mesita's platform balance is neither reserved nor debited. Mesita still asks the owner for the statement's total ([Closing a place](closure.md), step 7).

## Not confirmed on Stripe

No account row stores its controller (`place_payment_accounts` keeps charges, payouts and requirements only), so this reading is from the code and Stripe's docs. To confirm, read one place account in each mode (`GET /v1/accounts/{id}`, `controller.losses.payments`) in the Stripe Dashboard or the API. Agents never write to live Stripe.

## The open question

Stripe's rule says who carries a balance the place cannot repay. It does not say what Mesita does when a closure refund itself cannot go through because the place's balance is short. The choice, for Pato:

- **A. Leave it to Stripe.** Refund each guest; if the balance goes negative, Stripe recovers it from the place or carries the loss. Mesita pays nothing and asks the owner for the statement. Risk: a pattern of negative accounts on Mesita's platform can bring Stripe's risk review to Mesita.
- **B. Mesita covers the shortfall.** Before refunding, staff check the place's available balance; where it is short, Mesita transfers the difference to the place's account from the platform and bills the owner for it. Guests are always paid; Mesita carries the risk of not collecting.

Until Pato decides, staff follow A. A refund Stripe refuses for lack of funds is recorded on the statement's note and on the Linear issue, never paid from Mesita's balance.
