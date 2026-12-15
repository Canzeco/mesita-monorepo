# Refunds

Only Mesita staff refund, by hand, in full, and only credit the guest has not spent. There is no place-facing refund door and no guest request button. A card refund always comes off the place's Stripe balance. The same ledger rule runs for a refund made in Admin, one the owner makes on their Stripe dashboard, and a lost dispute.

## When staff return money

Four cases only, each decided by a person:

1. Mesita's own error: a double charge, or a charge that gave no credit.
2. Fraud or an unauthorised card.
3. A place that closed for good: its refund ticket, paid by bank transfer, never through Stripe ([The refund ticket](../closure/refund-ticket.md)).
4. Where the law requires it.

Nothing refunds automatically.

## Where staff refund

- **Money issues.** A purchase or bill payment listed on Admin › Configurations › Payments › Money issues has **Refund** there ([Money issues](money-issues.md)). It calls `admin-payment-refund`, the only refund door, with `{ kind: "purchase" | "payment", id }`, and refunds in full.
- **A closed place's refund ticket** pays whoever holds the credit, on Credit Lines › Closures. The rest of this page is about card refunds.

An ordinary, healthy purchase appears on no Admin screen with a Refund button. The server would accept its id, but no screen sends one.

The owner's Business console shows no refund on a voucher row; Monitor's voucher page draws a line saying only Mesita staff refund (`refund_note`, from `money_config.checkout_copy.staff_refund`).

## The rule for a purchase

`admin-payment-refund` (`_shared/wallet/refund-handler.ts`, `money-admin.ts`):

- **Spent credit refuses.** A purchase whose credit the guest already spent, even in part, answers 409 `credit_spent` with `spent_cents`. Credit an accepted bill holds (an `opening` or `open` row in `wallet_payments`) counts as spent. The check runs again under the guest's `wallet_lock` before Stripe is asked. Staff resolve such cases with the guest and Mark resolved.
- **One attempt per amount.** Each Stripe refund is one claimed attempt per row and target amount (`wallet_refund_begin`, rows in `wallet_refund_attempts`; a basket's attempt sits on its smallest row). Its Stripe Idempotency-Key comes from that attempt, so a double tap or a retry refunds once and the second press answers `refund_in_progress`.
- **Definite and unknown failures.** Only a definite Stripe refusal (a 4xx other than 408, 409 and 429) marks the attempt failed and frees the amount for a retry; the answer is 502 `refund_failed` with `stripe_code`. A network error, timeout, 5xx, 408, 409 or 429 leaves the attempt pending and answers `refund_failed` saying the result is unknown: do not start another refund.
- **Takeover.** A pending attempt idle 15 minutes is taken over by one caller (`wallet_refund_begin` answers `taken_over`, `amount_cents`, `age_seconds`) and resent with the same attempt id, amount and Idempotency-Key. A takeover older than 23 hours first lists the PaymentIntent's refunds and matches `metadata.attempt_id`, because Stripe's idempotency keys last 24 hours.
- **The other mode.** A row from the other Stripe mode is refused.

Other answers: `nothing_to_refund`, `not_configured` (no Stripe key), `gone` (no such row). The reply names `card_refunded_cents` and `credit_refunded_cents`.

## What the ledger does

`wallet_refund_purchase` runs for every refund, whoever made it:

- It takes back the purchase's bonus and whatever paid credit is still available, less what accepted bills hold.
- Whatever it cannot take back is booked **uncovered**, and the purchase goes to `needs_review`, so it lists on Money issues.
- Credit the guest moved into an open gift link is not available, so it is booked uncovered too. When the guest takes that link back, `wallet_take_back_gift` reverses the uncovered amount out of the returning credit (reason `gift_back`), oldest purchase first, and a purchase with nothing left uncovered moves to `refunded` or `partly_refunded` ([Sending credit › Take back](../gifts/sending-credit.md#take-back)).
- An open bill is left alone: a waiter may be at the table.
- It reads the wallet at `clock_timestamp()` once `wallet_lock` is held, as `wallet_send_credit` does, so a gift that won the lock first counts as spent and the ledger never goes below zero.

A refund made on the place's Stripe dashboard reaches Mesita as `charge.refunded` on `webhook-stripe-event` (`_shared/wallet/connect-events.ts`, the event's work in `connect-event-dispatch.ts`), which runs the same function. A refund after a lost dispute adds back what the dispute took, because Stripe's `amount_refunded` does not count it.

## Who pays

The money comes off the place's Stripe balance, since the charge was made on its account; the Credit Account says refunds and card disputes are carried by the place. Stripe's own fee is not returned. Mesita's fee is taken at the charge only while `money_config.collect_fee` is on, and it is off, so today no charge carries one. A full refund of a row that did carry one returns it (`refund_application_fee`); a refund the owner makes on their dashboard and a lost dispute return none ([Mesita's fee](../pricing/mesitas-fee.md)).
