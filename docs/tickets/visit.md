# 1. Visit (paying a bill)

The live checkout is waiter-led: QR, Guest, Bill, Payment, Receipt, on one 10-minute clock. The scan is the waiter's key, and every checkout opens on "Is this your guest?" with the guest's photo and first name before any amount (MESITA-5727, MESITA-5793). It ends Completed or Cancelled. A refund after Completed is no visit status: it is words on the row's line. Full rules: Docs › Credits, "Pay is waiter-led" (MESITA-5271).

```mermaid
flowchart LR
  QR["0 QR scan"] --> INPROGRESS["IN PROGRESS: 1 Bill, then 2 Payment (guest Pay + waiter Receive)"]
  INPROGRESS -->|"the bill is paid: 3 Receipt"| COMPLETED["COMPLETED"]
  INPROGRESS -->|"ended without payment"| CANCELLED["CANCELLED: carries a reason"]
  CANCELLED -.->|"new checkout"| QR
```

Cancelled has seven causes: guest ✕, waiter ✕ (with one of six reasons), time ran out (10:00), the waiter silent or the guest silent past their grace (each only on their turn), the guest's Not my bill, or the waiter's Not this guest. Every one stores its reason ([Visit cancel reasons](visit-cancel-reasons.md)).

The hourly checkout limit (MESITA-5762): before `pay_bill_open` writes a new bill it takes one slot of the named limit `pay_bill_checkouts_per_guest_hour` for the guest (`limit_take`, the number Pato sets in the admin console). Past the number it answers `checkout_limit` with `retry_at`, writes no bill, holds no credit, and the refusal is logged in `app_limit_hits`. A rescan of a bill already running takes no slot; the QR scan and Send again are both gated. It is the one per-guest cap; the place's cap of 300 checkouts an hour stays, and with the named limit off nothing caps a single guest. The waiter page gets HTTP 429 (`billRefusal` in `_shared/bills/pay-bill.ts`) and reads the refusal in English or Spanish from the browser's language. The guest's poll, `consumer-pay-code-get`, answers `checkout_limit: true` for two minutes after a refused scan while no bill runs (`limitHitSince` in `_shared/core/limits.ts`, a read that takes no slot; a failed read answers false and never fails the poll), and the phone's QR screen shows the catalog key `pay.checkoutLimit` (en, es-MX, pt-BR).

| Status | Colour | When |
| --- | --- | --- |
| In progress | Amber | The bill is open: the QR was scanned, the bill sent or answered, and it is not yet paid or ended |
| Completed | Green | The bill was paid. Credit the place later took back or gave back is words on the row's line, never a status |
| Cancelled | Red | Ended without payment. Only the bill's own page shows it, with the reason under the status; it is still no row in the guest's list |

A Cancelled checkout is not a row in the guest's list: the guest gets a notification. The place sees it in Business › Visits (MESITA-5275; the catalog's words since MESITA-5581): "Cancelled" in red with the catalog's reason, the bill struck through, Collected: Nothing; opened, it shows the reason with the waiter's note under it, and names no waiter (a waiter has no name or code, MESITA-6304, MESITA-6306).

A Completed visit is told once (MESITA-5809): the guest gets one Me › Notifications row, "{place} · MX$1,150 paid." (en, es-MX, pt-BR; "Your bill is paid." when the row names no amount), and one push behind the switch Bill payment completed (`bill_payment_completed`), titled with the place's name. `pay_bill_pay` is the only function that sets a bill paid (the guest's Pay, the waiter's Receive and the cash Received all reach it), and it writes the `bill_paid` row itself, in the same transaction and under the bill's row lock, through the service-role writer `pay_bill_notify_paid(bill)`: the payload holds the place, `amount_cents` and `currency` (whole minor units and the code) and how much was credits. A partial unique index, `consumer_notifications_bill_paid_key`, keeps one row per bill, so two paths settling the same bill write one row; a failed write only raises a warning and never undoes the payment. A Cancelled visit never passes `pay_bill_pay` and writes no row. The push is sent by `_shared/bills/bill-paid-push.ts` through the one sender, asked in the background by `guest-bill.ts` (accept), `close-bill.ts` (receive, received) and `business-cash-receive` (which names the bill as `bill_id`, `attempt_id` still read as its older name; a bill gone or not found is 404, MESITA-6156) when their answer says the bill is paid; the sender claims each row once, so a replayed answer sends nothing twice. The push data carries no amount and no id. Tapping the row opens the visit's ticket (the phone's `/me/visit?id`). pgTAP `bill_paid_notification.test.sql` and `bill_paid_notification_concurrent.test.sql` (Pay and Receive racing in two sessions) pin one row per bill.
