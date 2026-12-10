# The catalog

A status is a key, an English label (the same word in every language), a colour, whether it is final, and the statuses it may move to. Final means nothing leaves it: `canMove` refuses every move out of a final status. A voucher's Completed is not final, because a refund or the cardholder's bank can still reach it. Why a visit was cancelled, and how a bill read says it: [Visit cancel reasons](visit-cancel-reasons.md). What Business › Monitor and Admin › Offers read: [Monitor and admin tickets](monitor-tickets.md).

| Ticket | Status | Colour | Final | Moves to | Stored value it reads |
| --- | --- | --- | --- | --- | --- |
| Reservation | Pending | Amber | No | Calling · Confirmed · Declined · Cancelled · Expired | `pending`, no call on the line |
| Reservation | Calling | Blue | No | Pending · Confirmed · Declined · Cancelled · Expired | `pending` with the booking call `running` |
| Reservation | Confirmed | Green | No | Pending · Cancelled · Completed | `confirmed` |
| Reservation | Declined | Red | Yes | None | `declined` |
| Reservation | Cancelled | Grey | Yes | None | `cancelled` |
| Reservation | Expired | Grey | Yes | None | `unreachable`, `unresolved`, or `pending` past its time |
| Reservation | Completed | Green | Yes | None | `confirmed`, 4 hours after its time |
| Visit | In progress | Amber | No | Completed · Cancelled | `open`, `sent`, `declined`, `accepted` |
| Visit | Completed | Green | Yes | None | `paid` |
| Visit | Cancelled (carries a reason) | Red | Yes | None | `cancelled`, `expired` |
| Voucher | Processing | Amber | No | Paid, bonus pending · Completed · Failed | `opening`, `open`, `needs_review` never paid |
| Voucher | Paid, bonus pending | Blue | No | Completed · Disputed · Refunded | `paid`, bonus not landed yet |
| Voucher | Completed | Green | No | Disputed · Refunded | `paid` |
| Voucher | Failed | Red | Yes | None | `failed`, `expired` |
| Voucher | Disputed | Red | No | Paid, bonus pending · Completed · Refunded | `paid`, `partly_refunded` or `needs_review` after payment, with a dispute open at the bank; `paid` with a dispute the place lost, until the credit is taken back |
| Voucher | Refunded | Grey | Yes | None | `refunded`, whatever its dispute; `partly_refunded` and `needs_review` after payment, with no dispute open |
| Gift | Sent | Amber | No | Received · Taken back | `open` |
| Gift | Received | Green | Yes | None | `claimed` |
| Gift | Taken back | Grey | Yes | None | `taken_back` |
| Bid | Live | Amber | No | Paid, bonus pending · Completed · Expired · Cancelled · Failed · Taken by another place | `live` before `expires_at`; `accepting` for the place charging it (and the guest) |
| Bid | Paid, bonus pending | Blue | No | Completed | `accepted`, bonus not landed yet |
| Bid | Completed | Green | Yes | None | `accepted`, 3 hours after the accept |
| Bid | Expired | Grey | Yes | None | `expired`, or `live` past `expires_at` |
| Bid | Cancelled | Grey | Yes | None | `cancelled` |
| Bid | Failed | Red | Yes | None | `failed` |
| Bid | Taken by another place (Business only) | Grey | Yes | None | `accepting` or `accepted` with another `accepted_place_id` |

## Stored values and the mappers

The database stores older words. Five pure mappers in the catalog read a stored row into its catalog status: `reservationTicketStatus`, `visitTicketStatus` (with `visitCancelReason`), `voucherTicketStatus`, `giftTicketStatus`, `bidTicketStatus` (MESITA-6542; it takes the viewing place, so another place reads Taken by another place). `STORED_STATUSES` lists every value each status column can hold, and the catalog's test maps each one to exactly one status.

**The tables enforce the catalog** (MESITA-5547): each status column's CHECK holds exactly its `STORED_STATUSES`, and a `BEFORE UPDATE OF status` trigger on `pay_bills`, `wallet_purchases` and `wallet_gifts` (`internal.ticket_refuse_final_move`) refuses any move out of a final stored value (visit `paid` · `cancelled` · `expired`; voucher `failed` · `expired` · `refunded`; gift `claimed` · `taken_back`) with `check_violation` 23514. One door stays open: a failed or expired voucher purchase may become `paid`, so a late Stripe completion still credits the guest.

## Reservations

The reservation lists answer the catalog status (MESITA-5546): `consumer-reservations-list` and `admin-reservations-list` return `ticket_status` on every row, read by `reservationTicketStatus` on each request and never stored, beside the older `state` and `attempts_state`. A pending ticket reads Calling while its booking call is on the line and Pending again when the call ends. The guest's Bookings read the field (MESITA-5580), and so does the admin console's Places › Reservations (MESITA-5582). How each status is reached: Docs › Reservations, [The statuses](../reservations/reservation-calls.md).

## Vouchers and gifts in the wallet

The wallet answers the catalog status (MESITA-5545): `consumer-wallet-get` returns `ticket_status` on every balance entry (the status of the purchase or the gift the line belongs to; null on a line that belongs to neither, such as a payment), on every `gifts` row and on every `sent_links` row, and `consumer-voucher-purchase-get` returns it beside the poll's `status`. `ticketStatusesOf` in `_shared/wallet/wallet.ts` reads each purchase through `voucherTicketStatus` and each gift through `giftTicketStatus` on each request; nothing is stored. The older fields stay beside it. The guest's Tickets read the field (MESITA-5580).

**A purchase's status.** It reads Paid, bonus pending until its bonus entry's `available_at` passes. Disputes and part refunds (MESITA-5643):

- A purchase refunded whole (`refunded`) reads Refunded whatever its dispute.
- An open dispute wins over every purchase that still holds money: `paid`, `partly_refunded`, and `needs_review` after payment all read Disputed while the bank decides.
- A `paid` purchase whose dispute is lost (`LOST_DISPUTE_STATUS`) also reads Disputed, never Completed or Paid, bonus pending: the bank took the money and the credit is still with the guest; once the reversal is written the row is no longer `paid` and reads Refunded.
- So a part refund that is later disputed reads Refunded, then Disputed, then Refunded again; no stored value changes on those moves, so the table's final-status trigger never sees them.

A part refund has no status of its own: the catalog's `voucherRefundedLabel` says "Refunded MX$200 of MX$1,000" when 0 < `refunded_cents` < `amount_cents` and the bare word Refunded otherwise, judged by the amounts and not by the stored status. The Business Monitor and Admin › Offers say the part; the guest's Tickets say the bare word.
