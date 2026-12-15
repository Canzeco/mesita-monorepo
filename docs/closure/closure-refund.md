# The closure refund

On a closed place's statement, each guest row has **Refund**. One press sends back to the guest's card the unspent money they paid at that place and cancels the bonus that came with it. It refunds only the guest's own purchases, never more than they paid, and it comes off the place's Stripe balance.

## Where and who

Refund shows only on a closed place's statement (Admin › Places › Credit Lines › All places › Statement), on each guest row with credit on the ledger. It calls `admin-place-closure-refund` (`_shared/wallet/closure-refund.ts`). It refuses:

- an open place: `place_open`;
- a guest with an open card dispute at the place: `dispute_open` (wait for Stripe, [Disputes](../disputes-and-refunds/disputes.md));
- a guest with an open bill at the place: `bill_open`, a `wallet_payments` row in `opening` or `open` (wait until the waiter closes or releases it).

## The rule

`closureRefundPlan` is pure and works in three steps:

1. **Which credit is whose.** The guest's credit at the place is their ledger balance there (a bonus still pending included), less what their open bills hold. Their purchases' credit is spent oldest first, so what is left belongs to the newest purchases: walking from the newest, each purchase keeps the smaller of what is left of its own credit and what is left of the balance.
2. **The bonus is cancelled, not paid.** Within one purchase, the refund is what is left of it less its bonus still standing, never more than the price not yet refunded.
3. **The rest is cancelled.** After the card refunds, what is left of each purchase's credit is the rest of its bonus; `wallet_closure_cancel` takes it off with reason `closure`.

Examples on a MX$1,000 voucher with a MX$150 bonus: untouched, the refund is MX$1,000; after spending MX$500 (MX$650 left) it is MX$500; after spending into the bonus (MX$50 left) it is nothing.

## How it runs

- Each card refund is the usual one ([Refunds](../disputes-and-refunds/refunds.md)): one per charge, a basket once, with `wallet_refund_begin`'s claim and key, so a double tap refunds once. It skips the `credit_spent` refusal, since the plan already refunds only unspent money.
- `wallet_closure_cancel` dates a pending part when it lands, and caps the rest by Available less the guest's open bill holds there (the same subtraction `wallet_refund_purchase` makes), never more than the purchase's own credit. It must, because `pay_bill_pay` spends a held amount without a balance check, so a cancel that ignored the hold could take the ledger below zero once the bill is paid.
- Available is read at `clock_timestamp()` once `wallet_lock` is held, never at the call's start, so a gift sent at the same moment that won the lock first is subtracted.
- A second press finds nothing left: `nothing_to_refund`.

The answer names what went to the card and what was cancelled. A refusal after part of it went through names `refunded_cents`.

## What it does not cover

Credit a guest holds beyond their own purchases (credit another guest sent them) is not refunded and stays on the statement. Staff refund it to the sender by hand ([Staff procedures](procedures.md)).

## Who pays

The refund comes off the place's Stripe balance: the voucher was a direct charge on its connected account, and the Credit Account says refunds and card disputes are carried by the place. If that balance is short, Stripe takes the account negative; with `losses.payments = stripe`, Stripe recovers it from the place or carries the loss, and Mesita's own balance is not touched ([Negative Stripe balances](negative-balances.md)). A charge that carried Mesita's fee (`fee_collected` = `application_fee`) returns its share of the fee with the refund (`refund_application_fee`); a charge without one returns none ([Charging](../stripe-connect/charging.md)).
