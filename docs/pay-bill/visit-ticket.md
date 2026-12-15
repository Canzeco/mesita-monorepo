# The visit ticket

A visit is one checkout at the table: from the waiter's scan to the bill paid or ended. Its ticket has three statuses: In progress while the bill runs, Completed once it is paid, Cancelled if it ended without payment, always with a reason. Only a paid bill is a visit in the guest's list. A refund after Completed is never a visit status; it is words on the row's line. The shared ticket rules are [Tickets](../tickets/README.md).

```mermaid
flowchart LR
  QR["QR scan"] --> INPROGRESS["IN PROGRESS: Amount, Method, Cash pay (guest I paid, then waiter I received)"]
  INPROGRESS -->|"the bill is paid: Receipt"| COMPLETED["COMPLETED"]
  INPROGRESS -->|"ended without payment"| CANCELLED["CANCELLED: carries a reason"]
  CANCELLED -.->|"new checkout"| QR
```

| Status | Colour | When |
| --- | --- | --- |
| In progress | Amber | The QR was scanned, the bill sent or answered, and it is not yet paid or ended |
| Completed | Green | The bill was paid. Credit the place later took back or gave back is words on the row's line, never a status |
| Cancelled | Red | Ended without payment, with a reason |

A bill is Completed by the guest's card or credits when they cover it all, and at the table only by the waiter's I received after the guest's I paid: the guest's own session is refused at every waiter door, 403 `own_bill` ([How a bill is paid](pay-is-waiter-led.md#a-guest-is-never-their-own-waiter)), so a guest cannot open, send or Receive their own bill and mint a Completed visit nobody collected. A call with no session is refused too: only a phone the owner paired gets a waiter's key, 403 `pair_needed` otherwise ([Paired waiter phones](the-waiters-side.md#paired-waiter-phones)).

A bill ends Cancelled in six ways: the guest's ✕, the waiter's ✕ (with one of six reasons), the clock running out at 10:00, the waiter or the guest silent past their grace on their turn, or the guest's Not my bill. Every one stores its reason ([Visit cancel reasons](visit-cancel-reasons.md)).

## How the status is read

The status is never stored. `billTicket()` in `_shared/bills/pay-bill.ts` reads the bill's step (`billState()`) through the catalog's `visitTicketStatus`, so a bill past its 10-minute clock reads Cancelled (Timed out) before any sweep writes it. Every bill read carries three fields and no other status word: `ticket_status` (`in_progress` · `completed` · `cancelled`), `cancel_reason`, and `state`, the handshake step (`open` · `sent` · `accepted` · `confirming` · `declined` · `paid` · `expired` · `cancelled`; `confirming` is an accepted bill whose payment is going through). The reads and the wire are in [Visit cancel reasons](visit-cancel-reasons.md).

## Who sees what

- **The guest.** A Cancelled checkout is not a row in the guest's list; the guest's QR screen shows the red Checkout ended page, whose reason sentence ends "Nothing was paid." No notification is written for a bill that ends unpaid. Completed visits come from `consumer-visits-list`, 50 at a time; a row opens the visit's ticket (`/me/visit?id`). Its card part is named as Stripe charged it, "Visa •• 4242" (`paid_with` on the part, from `wallet_payments.card_brand` and `card_last4`), or just "Card" when none is recorded.
- **The place.** Business › Visits shows every bill. A cancelled one reads "Cancelled" in red with the catalog's reason, the bill struck through, Collected: Nothing; opened, it shows the reason with the waiter's note under it. It names no waiter: a waiter has no name or code ([Monitor and admin tickets](../tickets/monitor-tickets.md)).

## "Your bill is paid"

A Completed visit is told once. The guest gets one Me › Notifications row, "{place} · MX$1,150 paid." (en, es-MX, pt-BR; "Your bill is paid." when the row names no amount), and one push behind the guest's switch Bill payment completed (`bill_payment_completed`), titled with the place's name.

- **The row.** `pay_bill_pay`, the only function that sets a bill paid (the guest's Pay, the waiter's Receive, a card settle and Business's cash receive all reach it), writes the `bill_paid` row itself, in the same transaction and under the bill's lock, through `pay_bill_notify_paid(bill)`. The payload holds the place, `amount_cents`, `currency` and how much was credit. A partial unique index, `consumer_notifications_bill_paid_key`, keeps one row per bill, so two paths settling the same bill write one row. A failed write only raises a warning and never undoes the payment. A Cancelled visit never passes `pay_bill_pay` and writes no row.
- **The push.** `_shared/bills/bill-paid-push.ts` sends it through the one push sender, asked in the background by `guest-bill.ts` (Pay), `close-bill.ts` (Receive) and `business-cash-receive` when their answer says the bill is paid. The sender claims each row once, so a replayed answer sends nothing twice. The push data carries no amount and no id.

pgTAP `bill_paid_notification.test.sql` and `bill_paid_notification_concurrent.test.sql` (Pay and Receive racing in two sessions) pin one row per bill.
