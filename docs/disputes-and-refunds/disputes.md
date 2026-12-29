# Disputes

A dispute (a chargeback) is a guest's bank taking a card payment back. While a dispute on a voucher purchase is open, the guest's credit at that place is held so it cannot be spent. If the place wins, the hold is released and nothing moves. If the place loses, the ledger reverses what is left of the purchase, exactly as a refund does, and the hold ends. The place's connected account carries the disputed money.

## How Mesita hears of it

Stripe sends `charge.dispute.created` and `charge.dispute.closed` to the Connect webhook, `webhook-stripe-event` (`_shared/wallet/connect-events.ts`; the dispute work is in `connect-event-dispatch.ts` and `connect-event-dispute.ts`). The webhook is signed with `STRIPE_CONNECT_WEBHOOK_SECRET`; with no secret it answers 503 `not_configured`, and the cron and wallet reads settle purchases without it. Every voucher purchase sharing the dispute's PaymentIntent is flagged with Stripe's dispute status the moment it opens, and a purchase with an open dispute reads **Disputed** in Admin.

A dispute on a bill payment flags nothing on the guest's credit: only a purchase of credit is held.

## The hold

- `wallet_dispute_hold_open` writes one `wallet_dispute_holds` row per Stripe dispute.
- The hold covers the guest's credit at that place up to the purchase's face value still standing. It is a balance hold, not tracking of particular credit: the held amount is worked out at read time by `wallet_balance` and `wallet_balances`, so a later spend, refund or cancelled bill moves it with the balance.
- Pay Bill and sending credit to a friend cannot spend held credit.

**A voucher nobody took yet** ([Quick Checkout](../vouchers/quick-checkout.md)) has no guest's credit to hold: the open dispute blocks taking it instead. Won, it can be taken; lost, the credit is cancelled as a refund does. For these the webhook reads the dispute as Stripe holds it now, so an "opened" that arrives late never holds credit for a dispute already over.

## The outcome

- **Won** (or `warning_closed`): the hold is released. No credit moves.
- **Lost**: the webhook reads the charge from Stripe, runs `wallet_refund_purchase` with reason `dispute_lost` for what the dispute took ([Refunds](refunds.md): the bonus and remaining paid credit come back, the rest is booked uncovered and the purchase goes to `needs_review`), then ends the hold. The reversal runs first, so held credit is never spendable in between and the guest never loses it twice. Both steps are safe to replay, so Stripe's retry after a crash finishes the job.

Only a lost dispute moves credit.
