# Connect Stripe

The owner presses Connect Stripe on Business › Commerce; Mesita creates the place's connected account (once) and sends the owner to Stripe's hosted onboarding, where Stripe collects the identity, business and bank details. When Stripe says the account can charge, the place is **ready**. The account's money posture is fixed at creation: the place pays Stripe's fees, and Stripe, not Mesita, carries a negative balance the place cannot repay.

## Starting onboarding

`business-payment-onboarding-start` (`_shared/business/connect-onboarding.ts`), owner or Mesita staff only:

1. **The country.** The body's country, else the one the place's currency names (`countryForCurrency`, with the place's own country for a currency many countries share). It must be Mexico, the US or Canada (`CONNECT_COUNTRIES`).
2. **The account.** If the place has no account row in the current payments mode, the door creates one in Stripe and stores it in `place_payment_accounts`. A row from the other mode cannot be reached with this key, so it is replaced and archived (below). The idempotency key is per place and mode, so a double tap creates one account. The first one also opens the place's [Commerce account](../credit-lines/commerce-accounts.md) number 1.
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

In Stripe's words the account is neither Standard, Express nor Custom: Standard's money posture with an Express dashboard. What `losses.payments = stripe` means when refunds or disputes take a closing place's balance below zero is in [Negative balances](../closure/negative-balances.md). Referrers have no Stripe account: they are paid in their bank ([The bank account](../referrals/bank-account.md)).

## Changing the account

A place has one current Stripe account. Its owner can change it from the Stripe row's **Change account** button; selling never stops (MESITA-7108).

1. `business-payment-onboarding-start` with `replace: true` creates another account and stores it in `place_payment_accounts_other` as `pending`. A place has at most one pending account; the button then continues its setup.
2. The current account keeps taking every payment while the new one is being set up.
3. When Stripe says the new one can charge (its `account.updated` event, or Commerce opening), `place_payment_account_promote` swaps them in one transaction. The old account becomes `archived`, with who replaced it, when and why (`replaced`, `other_mode`, or `not_finished` for a setup nobody will finish).

An archived account takes no new payment. A voucher purchase a guest left open on it is cancelled when they tap again, and one already paid still credits (`sellsOn` in `_shared/wallet/voucher-card.ts`). It is never forgotten: a refund, a dispute or a late payment on it settles as on the current account, because every sale stores the account it was charged on and the Connect webhook reads both tables. The money in it stays its holder's, in Stripe, and its payouts stay on the owner's [Payouts page](../business-app/monitor.md) beside the current account's.

## A new owner

A Stripe account pays one person's bank, so it belongs to the owner who connected it (`owner_id`). When the place changes hands, by a handover, a staff decision or an owner who leaves, card payments pause at once: new vouchers, bids and bills by card. Cash bills, the credit guests hold and the place's switches do not move.

The new owner has two ways to resume, both on the Stripe row, which reads **New owner**:

- **Connect my Stripe**: the steps above, from a new account. Nothing is charged until it is ready.
- **Keep this account**: `business-payment-account-confirm`. The page warns that payments go to the bank account already connected. Payments resume at once if Stripe still charges. It is offered only for an account whose setup was finished: an unfinished one is its first owner's to finish.

Until then nobody at the place opens the former owner's dashboard or setup (409 `confirm_stripe`). The former owner's payouts are never on the new owner's Payouts page, unless the new owner keeps that account. `place_payment_accounts.payout_owner_id` remembers the last real owner while the account waits for one. Mesita staff can do either for the owner. A setup a former owner left unfinished can never become the place's account. An owner who gets the seat back finds their own account working again.

The same step runs when Mesita opens another [Commerce account](../credit-lines/commerce-accounts.md) for the place: the Stripe account waits until the owner keeps it or connects another.

In the database, `stripe_charges_enabled` is what Stripe last said and `charges_enabled` is that AND `owner_confirmed`. Triggers keep both from the owner's seat, so every door that reads `charges_enabled` obeys the rule. Credit has a second lock, the new owner's signature ([Sign the Credit Account](../credit-lines/sign-the-credit-account.md)).

## Ready

`stripe_ready` is true when the place's account charges cards in the payments mode. It is read from the stored snapshot in `place_payment_accounts` (`charges_enabled`, `details_submitted`, `payouts_enabled`, `requirements_due`, `disabled_reason`), through one reader, `_shared/business/onboarding-state.ts`.

The snapshot is refreshed in three ways: `business-payments-get` re-reads it from Stripe when Commerce opens; the Connect webhook's `account.updated` event stores Stripe's change ([Disputes and refunds](../disputes-and-refunds/README.md) lists the webhook); and a door about to refuse for "not ready" (signing the Credit Account, requesting a line) asks Stripe first. When Stripe cannot be asked, the answer is unknown, never a false "Connect Stripe first".

## The dashboard

`business-payment-dashboard-open` gives the owner (or staff) a one-time link into the place's Express dashboard, which has no login of its own. An account created without a dashboard gets a plain refusal.
