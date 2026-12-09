# Visit cancel reasons

A Cancelled visit ([The catalog](the-catalog.md)) carries one reason, stored on the bill (MESITA-5702): `pay_bills.cancel_reason`, one of the catalog's 13 keys, and an optional `cancel_note` of 1 to 140 characters, allowed only with a reason. Both are written in the same statement that ends the bill.

## The 13 reasons

In the staff's words (`VISIT_CANCEL_REASONS`: Monitor, the admin console), and who sets each:

- `not_my_bill` Not the guest's bill: the guest's Not my bill refusal.
- `guest_cancelled` Guest cancelled: the guest's ✕.
- `waiter_cancelled` Waiter cancelled: kept for the bills a waiter cancelled before a reason was required (MESITA-5828); no new bill gets it.
- `timed_out` Timed out: the 10-minute clock.
- `guest_disconnected` Guest disconnected: the guest silent past the guest's grace on their turn (30 s by default, set on Configurations › Offers; [10c](../credits/pay-live-screens.md)).
- `waiter_disconnected` Waiter disconnected: the waiter silent past the waiter's grace on their turn (15 s by default, same place).
- `closed` Closed before it was paid: a bill that ended with none of the above (a payment that failed at the waiter's Confirm).
- `not_same_person` Not the same person · `wrong_amount` Wrong amount · `guest_left` Guest left · `technical_problem` Technical problem · `guest_asked` Guest asked to cancel · `other` Other: the waiter's six (`WAITER_CANCEL_REASONS`), picked on the waiter's page when ending the visit (MESITA-5808).

## How a reason is written

- **`pay_bill_end`** takes the reason and note as `p_reason` and `p_note` (after `p_now`); a reason outside the list or a note over 140 characters answers `bad_request` and ends nothing; a blank note is none. When the caller sends no reason, a `BEFORE INSERT OR UPDATE OF status, cancel_reason` trigger on `pay_bills` (`internal.pay_bill_cancel_reason_fill`) stores the derived one (the first seven, from `not_mine`, `ended_by`, `left_by` and the status), so no cancelled or expired bill is without a reason. CHECKs refuse a key outside the list, a reason on a bill that is not cancelled or expired, and a note without a reason or over 140 characters. `ticket_visit_cancel_reasons()` is the SQL list of the keys. `endTicket()` in `_shared/bills/pay-bill.ts` sends the reason and note only when set.
- **The waiter's ✕** is `service-bill-close` with `action: "cancel"` (MESITA-5777). It requires a `reason`, one of the waiter's six (`_shared/bills/close-bill.ts`; required since MESITA-5828, so every waiter's cancel is on record with why), and takes an optional `note`, trimmed, whitespace runs collapsed, at most 140 characters (`WAITER_CANCEL_NOTE_MAX`; only Other offers the note), no control characters. `cancelWhy()` checks both before the staff token or the bill is read: no reason ("Pick a reason to cancel"), a reason outside the six (a system one such as `timed_out` too), a long note or a note with control characters answers HTTP 400 `bad_request` and ends nothing, and a `bad_request` from `pay_bill_end` answers 400 too. A cancel on a paid bill answers 409 `paid` and stores no reason.
- **Who reads it.** The guest's and the waiter's bill reads return the reason and never the note; only the place's Monitor reads the note ([Monitor and admin tickets](monitor-tickets.md)). The guest reads the reason as a sentence said to them, in English, Spanish or Portuguese (pt since MESITA-5954; pt-BR reads `pt`), from the catalog's `VISIT_CANCEL_GUEST` through `visitCancelGuestSentence` (MESITA-5642), on the phone's visit page: "You cancelled this visit. Nothing was paid." · "Cancelaste esta visita. No se pagó nada."

## On the wire

Every bill read carries the visit's catalog status as `ticket_status` (`in_progress` · `completed` · `cancelled`) and the reason as `cancel_reason` (one of the 13 keys; null unless Cancelled), MESITA-5543. The four reads: `consumer-pay-code-get` and `service-bill-get` (on `bill`), `consumer-bill-get` (on `tab`), `consumer-visits-list` (on each visit, always `completed`). One function computes both, `billTicket()` in `_shared/bills/pay-bill.ts`: it reads `billState()` through the catalog's `visitTicketStatus` and `visitCancelReason`, so a bill past its 10-minute clock is Cancelled (Timed out) before any sweep writes it. The reason is the stored `cancel_reason` (bill reads select it and `visitCancelReason()` returns it when it is a catalog key); a bill read as Cancelled before any write ended it (past its clock) gets the derived one, Timed out.

**Three fields and no others** (MESITA-5810): a visit read answers its state with `ticket_status` (the catalog status), `cancel_reason`, and `state`, the handshake step from `billState()` (`open` · `sent` · `accepted` · `declined` · `paid` · `expired` · `cancelled`), a step and not a status: `bill.state` on the bill reads, `tab.state` on `consumer-bill-get` and `state` on each visit of `consumer-visits-list`. A bill accepted and past its deadline reads Cancelled with `state` `expired`. No read sends any other status word. The four refusals of the guest's tab answer HTTP 409 as `not_billed`, `bill_sent`, `guest_paying` and `unpaid` (`_shared/bills/tab.ts`).

**The phone reads `ticket_status` only** (MESITA-5804): whether a visit is open, its row, its page and Me's Tickets count come from the catalog status, and the step note under In progress ("Waiting for the bill.", "Not paid yet.") from `state`.
