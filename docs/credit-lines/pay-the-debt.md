# Pay the debt of an ended account

When a place's [Commerce account](commerce-accounts.md) is [terminated](terminate-a-commerce-account.md), the place owes Mesita what its guests held. It pays the whole debt at once, by card, on Stripe's page. When the money is in Mesita's hands the account becomes Settled by itself, and Mesita can pay the guests.

**Built, and off,** behind the same flag, `commerce_terminate`. While it is off both doors answer 404 `not_available` and no payment opens. The Stripe webhook and the cron never read the flag, so a payment already taken is always finished.

The states are drawn in [Commerce account](../../diagrams/commerce-account.md).

## What the place pays

| Line | Where it comes from |
| --- | --- |
| The debt | `commerce_accounts.owed_cents`, read again from the guests' credit when Pay is pressed |
| Card payment fee | Stripe's price for this payment, so that after Stripe takes its fee Mesita keeps the whole debt |
| Late charge | One amount per country. None is set, so nothing is added and the line does not show |

The server works out every amount under the place's money lock. The screen sends none.

**The fee** is configuration: one row per country in `commerce_debt_config`, set by a migration. For Mexico it is **5.4% + US$0.30**, read on 16 December 2026 on [Stripe's US price list](https://stripe.com/es-us/pricing/local-payment-methods): 2.9% + US$0.30 for a card, 1.5% more for a card from another country, 1% more when Stripe converts the currency. All three apply: Mesita's Stripe account is in the US, the restaurant pays with a Mexican card, and in pesos. The US$0.30 becomes pesos at the stored ECB rate. The total is (debt + late charge + fixed part) ÷ (1 − 5.4%), rounded up.

A country with no price answers `fee_not_set`, and the card says to ask Mesita. With no exchange rate from the last five days the answer is `fx_unavailable`.

Stripe's real fee is stored afterwards from its balance transaction, in the currency Stripe paid Mesita. If Mesita got less than the debt, Admin says by how much.

## Paying by card

The owner sees, on Business › Commerce (web and the Mesita Business app), what is owed, the fee, the total and one **Pay** button. Only the place's owner can press it; an editor is refused (`owner_only`).

`business-commerce-debt-start` takes `{ place_id, commerce_account_id, return_url, lang? }` and answers `{ url, resumed, payment_id, debt_cents, fee_cents, late_cents, total_cents, currency }`. It opens one Stripe Checkout on Mesita's **own** Stripe account, cards only, in the account's currency, in the Stripe mode of the rest of the guests' money (`PAYMENTS_STRIPE_MODE`). A Checkout lives 31 minutes.

- **Two taps are one Checkout.** An account has one live payment. The same person's second tap gets the same page back.
- **If the debt changed,** the old Checkout is ended at Stripe first and a new one opens at the new amount.
- **If the debt changes while somebody is paying,** what arrives is compared with the debt of that moment. Enough: it settles the debt, and anything over is the finding `commerce_debt_overpaid`. Less: the payment waits for staff and the account stays unpaid.

Codes: `bad_request`, `return_url_invalid`, `not_available`, `owner_only`, `no_account`, `not_ended`, `other_mode`, `already_paid`, `payment_in_review`, `in_progress`, `fee_not_set`, `below_minimum`, `above_maximum`, `fx_unavailable`, `stripe_unavailable`, `checkout_failed`.

## What Stripe says

Every payment is one row of `commerce_debt_payments`. Four things ask Stripe about it: the platform webhook, the cron `cron-wallet-settle` (every 5 minutes), a new press of Pay, and the page when the owner opens it. All of them read the payment from Stripe again and hand what it says **now** to one function, `commerce_debt_payment_sync`. So an event that arrives twice, late or out of order changes nothing.

| The payment | What happened | The account |
| --- | --- | --- |
| `open` | Its Checkout waits | Payment due |
| `expired` | It ended with no charge | Payment due |
| `clearing` | Paid; Stripe has not released the money. `available_on` is the day Stripe gives | Clearing |
| `settled` | Stripe says the money is available | Settled |
| `needs_review` | Money came that does not settle the debt | Payment due, or unchanged if another payment paid it |
| `refunded` | All of it went back | Payment due |
| `disputed` | The cardholder's bank took it back | Payment due |

**Settled is Stripe's word, never the clock's.** The day in `available_on` is a forecast; the account moves only when Stripe's balance transaction reads available.

**A dispute** can come months later, after the account settled. The account goes back to Payment due, the only way out of Settled, and the database allows it only when the payment really went back. [Refunds](../tickets/refund.md) already sent to guests stay sent; the others wait again. A dispute won puts the payment back, and it settles once Stripe returns the money. When a bank only asks a question (Stripe's `warning_` states) no money moves, so nothing changes.

**In review**, `review_reason` says why: `amount_mismatch` (another amount, currency or mode), `debt_rose` (the debt grew past it), `not_owed` (the debt was already paid), `part_refunded` (part was sent back). While a payment is in review nobody can pay again, so nobody pays twice. Staff refund it in Stripe's dashboard, and Pay comes back by itself. Each one is also a finding on Admin › Tickets › Sales ([Money issues](../disputes-and-refunds/money-issues.md)).

## A bank transfer

A place can pay outside Stripe. A super admin who saw the money in Mesita's bank account presses **Record a transfer** on Admin › Revisions › Activations › All places, and types the amount that arrived, the transfer's reference and a note.

`admin-commerce-debt-transfer` takes `{ place_id, commerce_account_id, amount_cents, reference, note }`. The amount must be exactly the debt plus any late charge; there is no card fee. The account is Settled at once, because a person saw the money. There is no undo. The same reference sent twice is recorded once. An open Checkout is ended first; if it was paid meanwhile, the transfer is refused.

Codes: `reference_required`, `note_required`, `amount_mismatch` (with what is owed), `payment_open`, `payment_in_review`, `already_paid`, `not_ended`, `no_account`, `other_mode`, `not_available`.

## For the guarantor

The person who signed as guarantor can pay the same debt, on [their own page](collection.md#the-guarantors-page) in the Mesita app. Their door, `consumer-guarantor-debt-start`, calls the same function as the owner's, `startDebtCheckout` (`_shared/business/commerce-debt.ts`), with `{ paidBy: "guarantor", payerId, email }`; `payerId` may be null, since a guarantor may have no Mesita account. The function does not check who the guarantor is: **the door does that first.** Everything else is the same, and there is still one live payment: when the guarantor presses Pay while the owner's Checkout is open, the owner's is ended first, and the other way round.

## In collection

An account [in collection](collection.md) is paid in the same ways, by the same people. A payment sent back or disputed leaves it at Payment due, never back in collection.

## For the guests' refunds

A refund can be paid when its account is `settled`. Until then the day to show is `available_on` of the payment that stands: `commerce_debt_state(account)` answers it as `payment.available_on`. It is null for a transfer, which is available at once.

## Know before turning it on

- **Cards only.** Mesita's US Stripe account takes no SPEI. A large debt may pass a card's limit; then the place sends a transfer.
- **Pesos in, dollars out.** Stripe pays Mesita in dollars at its own rate on the day. If the peso moves before Mesita pays the guests, the difference is Mesita's.
- **A dispute costs Mesita** Stripe's dispute fee, which the total does not cover.
- **An older account.** If a payment is disputed after the place opened its next account, the old one cannot be paid on the screen; staff see the finding.

Pinned by `tests/database/commerce_debt_payment.test.sql` and `_shared/business/commerce-debt.test.ts`.
