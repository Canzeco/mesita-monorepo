# Connect Stripe

The owner presses Connect Stripe on Business › Commerce; Mesita creates the place's connected account (once) and sends the owner to Stripe's hosted onboarding, where Stripe collects the identity, business and bank details. When Stripe says the account can charge, the place is **ready**. The account's money posture is fixed at creation: the place pays Stripe's fees, and Stripe, not Mesita, carries a negative balance the place cannot repay.

## Starting onboarding

`business-payment-onboarding-start` (`_shared/business/connect-onboarding.ts`), owner or Mesita staff only:

1. **The country.** The body's country, else the one the place's currency names (`countryForCurrency`, with the place's own country for a currency many countries share). It must be Mexico, the US or Canada (`CONNECT_COUNTRIES`).
2. **The account.** If the place has no account row in the current payments mode, the door creates one in Stripe and stores it in `place_payment_accounts`. A row from the other mode cannot be reached with this key, so it is replaced and its old id logged. The idempotency key is per place and mode, so a double tap creates one account.
3. **The link.** A Stripe `account_onboarding` link, returning to the console with `?stripe=return` (or `?stripe=refresh` when the link expired). The door answers `{ ok, url }`.

With no Stripe key on the server it answers 503 `stripe_off`; a Stripe failure answers 502 `stripe` with one plain sentence ("Stripe couldn't open the setup right now…"), and Stripe's own words go to the log.

## What the account is

Accounts are created with controller properties, not a Stripe account `type` (`accountCreateParams` and `CONNECT_CONTROLLER` in `_shared/business/payments-connect.ts`):

| Property | Value | Meaning |
| --- | --- | --- |
| `stripe_dashboard.type` | `express` | The owner sees balance, payouts and payments in Stripe's Express dashboard |
| `fees.payer` | `account` | The place pays Stripe's fees (`controllerFees(false)`, `_shared/wallet/fee.ts`) |
| `losses.payments` | `stripe` | Stripe carries a negative balance the place cannot repay |
| `requirement_collection` | `stripe` | Stripe verifies identity, business and bank account; Mesita handles no documents |

Capabilities are `card_payments` and `transfers`; the business profile carries MCC 5812 (restaurants), the place's name and its `https` website when known, and the account carries `metadata.place_id`. No email is set: Stripe's onboarding asks the owner for one, because a prefilled Mesita sign-in that already has a Stripe login (a Google one above all) locks the owner out of the setup.

The account is created with the API version `2026-06-24.preview` (`CONNECT_API_VERSION`, overridable by the env var `STRIPE_CONNECT_API_VERSION`), the first that accepts this combination. If Stripe refuses the Express pair, the door creates the account with no dashboard and the same money posture (`CONNECT_CONTROLLER_NO_DASHBOARD`). The fee payer and the dashboard type can never change on an existing account.

### How to run the fee-payer probe

Pato decided (MESITA-6699, again with the fee taken at the charge on MESITA-6768) that new place accounts make Mesita the fee payer (`fees.payer = application`). Before `CONNECT_CONTROLLER` and the API pin change, Stripe test mode must accept that for a Mexican account. From the repo root: `STRIPE_TEST_KEY=sk_test_... deno task stripe-probe` (`scripts/stripe-fee-payer-probe.ts`). It refuses any key not starting with `sk_test_`, creates one MX Express account with `fees.payer = application`, `losses.payments = stripe` and `requirement_collection = stripe` under API `2026-11-18.endive`, prints `PASS` or `FAIL` with Stripe's own message, and deletes the account. PASS unblocks the controller switch; FAIL keeps today's posture.

In Stripe's words the account is neither Standard, Express nor Custom: Standard's money posture with an Express dashboard. What `losses.payments = stripe` means when a closing place's refunds take its balance below zero is in [Negative balances](../closure/negative-balances.md). Referral partners' accounts (`_shared/partners/connect.ts`) are a different kind ([Referrals](../referrals/README.md)).

## Ready

`stripe_ready` is true when the place's account charges cards in the payments mode. It is read from the stored snapshot in `place_payment_accounts` (`charges_enabled`, `details_submitted`, `payouts_enabled`, `requirements_due`, `disabled_reason`), through one reader, `_shared/business/onboarding-state.ts`.

The snapshot is refreshed in three ways: `business-payments-get` re-reads it from Stripe when Commerce opens; the Connect webhook's `account.updated` event stores Stripe's change ([Disputes and refunds](../disputes-and-refunds/README.md) lists the webhook); and a door about to refuse for "not ready" (signing the Credit Account, requesting a line) asks Stripe first. When Stripe cannot be asked, the answer is unknown, never a false "Connect Stripe first".

## The dashboard

`business-payment-dashboard-open` gives the owner (or staff) a one-time link into the place's Express dashboard, which has no login of its own. An account created without a dashboard gets a plain refusal.
