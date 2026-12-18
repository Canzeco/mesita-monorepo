# The catalog

The catalog is the one list of ticket statuses: the four tickets (voucher, bid, visit, refund), plus the gift and the reservation, which wear the same box, each with a fixed set of statuses, and nothing outside it. It lives in `packages/place-profile/src/lib/ticket-catalog.ts`, with copies for the Edge Functions and the phone, mappers that read stored rows into statuses, and database constraints that hold the tables to it.

## One source, three copies

- **Source:** `packages/place-profile/src/lib/ticket-catalog.ts`. It imports nothing, so the same bytes compile under Deno and under the package's TypeScript.
- **Edge Functions:** `supabase/supabase/functions/_shared/tickets/catalog.ts`, a byte-identical copy.
- **Phone:** `apps/mobile/shared/src/generated/shared/lib/ticket-catalog.ts`.
- `deno task sync-shared` writes the copies. `sync-shared:check` and `_shared/guards/ticket-catalog-twin.test.ts` refuse drift.

## What a status is

A status is a key, an English label, a colour, whether it is final, and the statuses it may move to. **Final** means nothing leaves it: `canMove` refuses every move out of a final status. A voucher's Completed is therefore not final, because a refund or the cardholder's bank can still reach it.

## The table

| Ticket | Status | Colour | Final | Moves to | Stored value it reads |
| --- | --- | --- | --- | --- | --- |
| Reservation | Pending | Amber | No | Calling · Confirmed · Declined · Cancelled · Expired | `pending`, no call on the line |
| Reservation | Calling | Blue | No | Pending · Confirmed · Declined · Cancelled · Expired | `pending` with the booking call `running` |
| Reservation | Confirmed | Green | No | Pending · Cancelled · Completed | `confirmed` |
| Reservation | Declined | Red | Yes | None | `declined` |
| Reservation | Cancelled | Grey | Yes | None | `cancelled`, or `unreachable` (the place never answered) |
| Reservation | Expired | Grey | Yes | None | `unresolved`, or `pending` past its time |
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
| Bid | Live | Amber | No | Paid, bonus pending · Completed · Expired · Cancelled · Failed · Taken by another place | `live` before `expires_at`; `accepting` for the place charging it (and for the guest) |
| Bid | Paid, bonus pending | Blue | No | Completed · Disputed · Refunded | `accepted`, bonus not landed yet |
| Bid | Completed | Green | No | Disputed · Refunded | `accepted`, once its bonus has landed |
| Bid | Disputed | Red | No | Paid, bonus pending · Completed · Refunded | `accepted`, its purchase read Disputed by the voucher's rule |
| Bid | Refunded | Grey | Yes | None | `accepted`, its purchase read Refunded by the voucher's rule |
| Bid | Expired | Grey | Yes | None | `expired`, or `live` past `expires_at` |
| Bid | Cancelled | Grey | Yes | None | `cancelled` |
| Bid | Failed | Red | Yes | None | `failed` |
| Bid | Taken by another place (Business only) | Grey | Yes | None | `accepting` or `accepted` with another `accepted_place_id` |
| Refund | Pending | Amber | No | Processing · Bank account needed | None: worked out from the place's payment, the guest's bank account and the last payout |
| Refund | Processing (`clearing`, `ready`) | Blue | No | Pending · Bank account needed · Sent | The same |
| Refund | Bank account needed | Amber | No | Pending · Processing | The same |
| Refund | Sent | Blue | No | Completed · Bank account needed · In review | The same |
| Refund | Completed | Green | No | Bank account needed · In review | The same |
| Refund | In review | Amber | No | Pending · Processing · Bank account needed · Sent · Completed | The same |

Nothing about a Refund is final: a bank can send back money already paid. Its rules: [The Refund ticket](refund.md).

Why a visit was cancelled, and the 13 reasons: [Visit cancel reasons](../pay-bill/visit-cancel-reasons.md).

## Stored values and the mappers

The database stores its own words. Five pure mappers in the catalog read a stored row into its catalog status:

- `reservationTicketStatus`: needs the time now; a pending ticket with an open counter-offer waits until the offer's deadline (`pending_until`).
- `visitTicketStatus`, with `visitCancelReason` for a Cancelled visit.
- `voucherTicketStatus`: needs when the bonus lands and the dispute state.
- `giftTicketStatus`.
- `bidTicketStatus`: takes the viewing place, so any other place reads Taken by another place.

A refund has no mapper and no stored status: `refundState` in `_shared/refunds/refund.ts` works it out.

`STORED_STATUSES` lists every value each status column can hold, and the catalog's test maps each one to exactly one status.

**The tables enforce the catalog.** Each status column's CHECK holds exactly its `STORED_STATUSES`. A `BEFORE UPDATE OF status` trigger on `pay_bills`, `wallet_purchases` and `wallet_gifts` (`internal.ticket_refuse_final_move`) refuses any move out of a final stored value with `check_violation` 23514: visit `paid` · `cancelled` · `expired`; voucher `failed` · `expired` · `refunded`; gift `claimed` · `taken_back`. One door stays open: a failed or expired voucher purchase may become `paid`, so a late Stripe completion still credits the guest.

## Who sends `ticket_status`

The status is worked out on each request and never stored.

- **Reservations.** `consumer-reservations-list` and `admin-reservations-list` return `ticket_status` on every row, beside `state` and `attempts_state`. A pending ticket reads Calling while its booking call is on the line, and Pending again when the call ends. How each status is reached: [Reservations](../reservations/README.md).
- **Vouchers and gifts.** `consumer-wallet-get` returns `ticket_status` on every balance entry (the status of the purchase or gift the line belongs to; null on a line that belongs to neither, such as a payment), on every `gifts` row and on every `sent_links` row. `consumer-voucher-purchase-get` returns it beside the poll's `status`. `ticketStatusesOf` in `_shared/wallet/wallet.ts` does the reading.
- **Refunds.** `consumer-wallet-get` returns it on every `refunds` row.
- **Visits.** `consumer-visits-list` returns it on every visit.
- **Bids.** Bids are newer and send the catalog key in the bid's own `status` field, not `ticket_status`: `consumer-bids-list` for the guest and `business-bid-list` for the place reading it (`bidView` in `_shared/wallet/bid-view.ts`; the place's list, `listPlaceBids` in `_shared/wallet/bids.ts`, also sends `status_label`).
- **Business Monitor and Admin › Tickets › Sales:** [Monitor and admin tickets](monitor-tickets.md).

## A voucher's status in detail

A purchase reads Paid, bonus pending until its bonus entry's `available_at` passes. Disputes and part refunds follow four rules:

- A purchase refunded whole (`refunded`) reads Refunded, whatever its dispute.
- An open dispute wins over every purchase that still holds money: `paid`, `partly_refunded`, and `needs_review` after payment all read Disputed while the bank decides.
- A `paid` purchase whose dispute was lost (`LOST_DISPUTE_STATUS`) also reads Disputed, never Completed: the bank took the money and the credit is still with the guest. Once the reversal is written, the row is no longer `paid` and reads Refunded.
- So a part refund that is later disputed reads Refunded, then Disputed, then Refunded again. No stored value changes on those moves, so the final-status trigger never sees them.

A part refund has no status of its own. The catalog's `voucherRefundedLabel` says "Refunded MX$200 of MX$1,000" when 0 < `refunded_cents` < `amount_cents`, and the bare word Refunded otherwise, judged by the amounts, not the stored status. The Business Monitor and Admin › Tickets › Sales say the part; the guest's Tickets say the bare word.
