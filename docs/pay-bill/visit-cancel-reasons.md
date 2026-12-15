# Visit cancel reasons

Every Cancelled visit says why. The reason is stored on the bill (`pay_bills.cancel_reason`, one of the catalog's 13 keys) in the same statement that ends it, with an optional `cancel_note` of 1 to 140 characters, allowed only with a reason. A waiter must pick a reason to cancel; every other ending stores one derived from who or what ended it. The guest reads the reason as a sentence; only the place reads the note.

## The 13 reasons

In staff words (`VISIT_CANCEL_REASONS` in `packages/place-profile/src/lib/ticket-catalog.ts`), and who sets each:

- `not_my_bill` Not the guest's bill: the guest's Not my bill.
- `guest_cancelled` Guest cancelled: the guest's ✕.
- `waiter_cancelled` Waiter cancelled: kept on older bills a waiter cancelled with no reason; no new bill gets it.
- `timed_out` Timed out: the 10-minute clock.
- `guest_disconnected` Guest disconnected: the guest silent past their grace on their turn ([Live screens and silence](live-screens.md)).
- `waiter_disconnected` Waiter disconnected: the waiter silent past their grace on their turn.
- `closed` Closed before it was paid: an ending with no record of who ended it.
- The waiter's six (`WAITER_CANCEL_REASONS`), picked on the waiter's page: `not_same_person` Not the same person · `wrong_amount` Wrong amount · `guest_left` Guest left · `technical_problem` Technical problem · `guest_asked` Guest asked to cancel · `other` Other.

## How a reason is written

- **`pay_bill_end`** takes `p_reason` and `p_note` (after `p_now`), and a reason only with `p_by = 'waiter'`, one of the six. A reason outside the list or a note over 140 characters answers `bad_request` and ends nothing; a blank note is none. The guest, the clock and a silent side send no reason: a `BEFORE INSERT OR UPDATE OF status, cancel_reason` trigger on `pay_bills` (`pay_bills_cancel_reason`, running `internal.pay_bill_cancel_reason_fill`) stores the derived one from the status, `ended_by`, `left_by` and `not_mine` (`ticket_visit_cancel_reason`), so no cancelled or expired bill lacks a reason. CHECKs refuse a key outside the list, a reason on a bill that is not cancelled or expired, and a note without a reason or over 140 characters. `ticket_visit_cancel_reasons()` is the SQL list of keys. `endTicket()` in `_shared/bills/pay-bill-end.ts` sends the reason and note only when set.
- **The waiter's ✕** is `service-bill-close` with `action: "cancel"`. It requires a `reason`, one of the six (`_shared/bills/close-bill.ts`), and takes an optional `note`: trimmed, whitespace runs collapsed, at most 140 characters (`WAITER_CANCEL_NOTE_MAX`), no control characters. `cancelWhy()` checks both before the staff token or the bill is read. No reason ("Pick a reason to cancel"), a reason outside the six (a system one such as `timed_out` too), a long note or a note with control characters answers 400 `bad_request` and ends nothing; a `bad_request` from `pay_bill_end` answers 400 too. A cancel on a paid bill answers 409 `paid` and stores no reason.

## Who reads it

- **The guest** reads the reason, never the note, as a sentence said to them, in English, Spanish or Portuguese (pt-BR reads `pt`), from the catalog's `VISIT_CANCEL_GUEST` through `visitCancelGuestSentence`: "You cancelled this visit. Nothing was paid." · "Cancelaste esta visita. No se pagó nada."
- **The waiter** reads the reason, never the note, in staff words ([The waiter's key and cancel](the-waiters-side.md)).
- **The place's Monitor** reads both ([Monitor and admin tickets](../tickets/monitor-tickets.md)).

## On the wire

Every bill read carries the visit's catalog status as `ticket_status` (`in_progress` · `completed` · `cancelled`) and the reason as `cancel_reason` (null unless Cancelled). The four reads: `consumer-pay-code-get` and `service-bill-get` (on `bill`), `consumer-bill-get` (on `tab`), and `consumer-visits-list` (on each visit, always `completed`). One function computes both, `billTicket()` in `_shared/bills/pay-bill.ts`, through the catalog's `visitTicketStatus` and `visitCancelReason`. The reason is the stored `cancel_reason` when it is a catalog key; a bill read as Cancelled before anything wrote its ending (past its clock) gets Timed out.

A read answers its state in three fields and no others: `ticket_status`, `cancel_reason`, and `state`, the handshake step from `billState()` (`open` · `sent` · `accepted` · `confirming` · `declined` · `paid` · `expired` · `cancelled`): `bill.state` on the bill reads, `tab.state` on `consumer-bill-get`, `state` on each visit of `consumer-visits-list`. A bill accepted and past its deadline reads Cancelled with `state` `expired`. The four refusals of the guest's tab answer 409 `not_billed`, `bill_sent`, `guest_paying` and `unpaid` (`_shared/bills/tab.ts`).

**The phone reads `ticket_status` only** to decide whether a visit is open, its row, its page and Me's Tickets count; the step note under In progress ("Waiting for the bill.", "Not paid yet.") comes from `state`.
