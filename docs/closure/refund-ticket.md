# The refund ticket

A refund ticket settles what a closed place owes its guests: **one ticket per place**, never one per guest or per purchase. The place transfers Mesita the face value of the credit not yet spent, and Mesita transfers each guest their part. It is not a Stripe refund. Credit can be a gift, so the person holding it is often not the person whose card paid, and a card refund could only reach the payer. The ticket pays whoever holds the credit.

## What the place owes

The face value of the unspent credit, bonus included: MX$1 for each credit (US$1 at a place that sells in dollars). A place that received MX$100 for a voucher and issued MX$120 of credit, none of it spent, owes Mesita MX$120, and Mesita pays the guest MX$120.

## The steps

| Step | Who | Ticket reads | Stored |
| --- | --- | --- | --- |
| Open refund ticket | Staff, on a closed place | Waiting for the place (amber) | `open` |
| Place paid, with the transfer's reference | Staff, once the money is in Mesita's account | Refunding (blue) | `funded` |
| Guest paid, with a reference, for each guest | Staff, after each transfer | Refunding until the last one | `funded` |
| The last guest is paid | The same press | Completed (green) | `completed` |
| Cancel ticket, with a note | Staff, only before the place paid | Cancelled (grey) | `cancelled` |

No guest is paid before the place's money arrives (`not_funded`), and no step undoes a payment. The statuses are in [the ticket catalog](../tickets/the-catalog.md).

## Opening

`admin-place-refund-open` calls `admin_place_refund_open`, one transaction under the ledger's locks:

1. It refuses an open place (`place_open`), a second live ticket (`already_open`), a voucher still being paid (`purchase_in_flight`), a bill still open (`bill_open`), credit a card dispute holds (`dispute_open`), and a place that owes nothing (`nothing_owed`).
2. A gift link nobody took goes back to its sender, who then holds that credit.
3. It writes the ticket (`place_refunds`) and one row per guest with credit (`place_refund_guests`), whose amounts sum to what the place owes.
4. The credit leaves the ledger as `closure` entries, so it can be neither spent nor refunded a second time. A bonus still pending leaves on the day it would have landed, so no balance dips below zero.

Cancelling writes the same entries back with the sign turned.

## Paying

`admin-place-refund-update` takes `place_paid`, `guest_paid` or `cancel`. It records who pressed, when, and the bank's reference (at most 200 characters), and writes an `admin_operator_events` row. Mesita stores **no bank account number**: staff write to each guest by phone (the ticket shows their name, phone and code), ask where to send the money, make the transfer at the bank and paste only its reference.

## What the guest sees

Me › Tickets › Vouchers shows a **Refund** row: the place, the amount and the ticket's status, under Now until Mesita has paid them, then Completed under Earlier. A guest already paid reads Completed while others still wait. A tap says the place closed and that Mesita pays by bank transfer. A cancelled ticket shows nothing, and their credit is back. The row comes from `refunds` in `consumer-wallet-get`. No notification is sent; staff contact each guest.

## Limits

- **The place does not pay.** The ticket waits, and the guests with it. Mesita advances nothing. How to collect waits on [the lawyer](../credits/for-the-lawyer.md).
- **A guest cannot be reached,** or closed their account. Their row stays unpaid and the ticket stays Refunding. Their row is kept when the account closes.
- **A card dispute opened later.** The bank may take from the place money it already paid to Mesita. Nothing nets the two; staff settle it by hand ([Disputes](../disputes-and-refunds/disputes.md)).
- **Test mode** has its own tickets: every read and write is in the server's Stripe mode.
