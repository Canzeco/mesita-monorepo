# The Refund ticket

A guest gets a **Refund** when a place ends its Merchant account while the guest still holds credit there. The credit locks, and the guest has one ticket that follows the money until it is in their bank account.

**It is not a refund of the sale.** Mesita sold nothing and makes no refunds ([Disputes and refunds](../disputes-and-refunds/README.md)). When the account ends, its contract makes the place owe Mesita the credit its guests hold. The place pays Mesita that debt, and Mesita passes each guest their part. So Mesita pays when the place pays, never before, and no screen promises a date or a guarantee. When the money cannot be recovered Mesita does not pay it in the place's stead: the ticket says so (MESITA-7180).

**Where it stands.** The ticket, its page, its notices and the function that pays are built. No Refund exists until an account ends, which waits for the flag `commerce_terminate`; and nothing is paid while `global_payouts` is off. Staff pay it in Admin › [Payouts](../admins/payouts.md). The lifecycle is drawn in [Refund](../diagrams/refund.md).

## One per guest, per ended account

[Terminate](../credit-lines/terminate-a-commerce-account.md) writes one `commerce_refunds` row per guest: their credit at that place at face value, bonus included. The row is the ticket. While the place has not paid, the amount follows the guest's credit: if their own bank gives them money back, it goes down. At zero there is no ticket.

A row with no guest is an unclaimed gift whose sender is gone. Staff see it; nobody can be paid.

## Its state

Worked out on each read by `refundState` (`_shared/refunds/refund.ts`) and never stored. Staff and the guest read the same one. The place's owner reads a shorter one, with no button ([After the end](../credit-lines/terminate-a-commerce-account.md#after-the-end)).

| Key | The guest reads | When |
| --- | --- | --- |
| `waiting` | Pending | The account is Payment due or In collection. The guest is not told which |
| `not_recovered` | Not recovered | In collection, and staff said [the money could not be recovered](../credit-lines/collection.md#when-the-money-cannot-be-recovered). Mesita does not pay it |
| `clearing` | Processing | The place paid and Stripe has not released the money. The ticket says Stripe's day (`available_on`) when there is one |
| `needs_bank` | Bank account needed | The account is Settled, and Stripe has no bank account it can pay, or the last payout came back |
| `ready` | Processing | Settled, with a bank account: staff can press Pay |
| `on_its_way` | Sent | Stripe has the payout |
| `paid` | Completed | Stripe posted it |
| `problem` | In review | Staff must act; the guest does nothing |

- **The place's payment went back.** A refund or a dispute of it makes the account Payment due again. A Refund on its way or paid stays so and keeps its amount. Every other one reads Pending again.
- **A payout that failed or came back** carried nothing, so that Refund follows the guest's credit again while the place owes, and can be paid again once the account is Settled.
- **Not recovered is not final.** The place still owes the debt. If it pays later, or staff take the debt back, the Refund moves on as usual. A Refund on its way or paid never reads Not recovered.
- **While `global_payouts` is off** nobody can add a bank account, so none is asked for: the ticket reads Processing and says Mesita keeps the money until bank payouts open.

## What the guest sees

- **The locked card** (`/wallet/place/<id>`) shows the amount with a lock and **See your Refund**. When none of it could be recovered, its line says so and that Mesita can't pay it.
- **Tickets** has a **Refunds** filter. A guest with none reads a short text, never steps (Pato, 2026-12-18, MESITA-7387; reworded 2026-12-22, MESITA-7657): sometimes a restaurant closes while the guest still has credits there, and it is rare; normally the restaurant pays that money back and Mesita sends it to the guest's bank; if it does not, Mesita follows up and does everything legally possible to recover the guest's money. The text never says a restaurant goes bankrupt, promises no result, and does not use the word "guaranteed" either way.
- **The page** (`/tickets/refund?id=`) is the one ticket design: the progress bar (Pending · Processing · Sent · Completed; Bank account needed and In review stand on Processing in amber; Not recovered takes the place of Processing, in red, with nothing after it), the status, the amount and one sentence; the place's Loyalty Card; the bank account; and What happened (locked, the restaurant paid, sent, paid; or locked and that the money could not be recovered, with the day). In review and Not recovered add **Write to us**.
- **The bank account** is one card (`bank-account-card.tsx`), over [Paying people in their bank](../disputes-and-refunds/paying-people.md). It shows until the money leaves, from Pending on, so a guest can be ready early. Not recovered does not show it: there is nothing to be ready for. While payouts are closed it has no button and gives no date.

All of it comes in `consumer-wallet-get`, for the signed-in guest only: `refunds`, and `locked.refund_ids` on a place's balance. Nothing of Stripe's is in it, and no reason for a problem. The guest web has none of this.

## What the guest is told

Each is a Me › Notifications row and a push, once ([What Mesita sends](../notifications/what-mesita-sends.md)): the credit locked, the restaurant paid, the money could not be recovered, the money was paid, the money came back. Each opens the ticket. Another one, for anyone Mesita pays, says their bank account changed.

## Paying one

`payRefund` (`_shared/refunds/pay-refund.ts`) takes one press: `request_id`, `refund_id`, `expected_cents` and `pressed_by`. The amount, the currency and the guest come from the row, never from a screen; when the row's amount is not the one staff confirmed, nothing is sent (`changed`, with the new amount). `refund_payout_open` decides in the database, holding the account's and the refund's rows, and links the payout to the refund in the same transaction.

- **Only while the account is `settled`,** which is when the place's money is in Mesita's hands. A dispute that lands between ready and the press is seen, and nothing is sent (`not_settled`).
- **Once.** Two presses, or a press after a lost answer, are one payout. While a payout is on its way or paid the database refuses to change the refund's amount or to unlink it.
- **A payout Stripe never confirmed** waits too when the place's payment went back.
- **Never across test and live,** and never while the flag is off.

Its own codes are `gone`, `not_settled` and `changed`; the rest are the payout's ([Paying people](../disputes-and-refunds/paying-people.md)). `readRefunds` gives staff every Refund, and `refundState` its state.

## Never both spent and refunded

An ended account's credit is in no balance, so it cannot be spent, gifted or bid, whatever the Refund's state. When the place opens its next account, the old credit does not show there.

## Deleting the account

A guest with an unpaid Refund is warned first, and the warning opens the ticket. One that could not be recovered gives no warning. The row stays after the account closes, but a closed account cannot add a bank account and hears nothing more ([Closing an account](../consumers/closing-an-account.md)).

Pinned by `tests/database/refund_ticket.test.sql` and `_shared/refunds/refund.test.ts`.
