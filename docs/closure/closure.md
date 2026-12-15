# Closing a place

Closing a place hides it from guests, stops every new sale there and keeps it stopped until staff reopen it. It moves no money: its [refund ticket](refund-ticket.md) does that afterwards. A closed place owes Mesita, in money, the credit its guests still hold there at face value.

## Disabled is not closed

A place is **disabled** automatically when Google stops reporting it as operating (the trigger `pulsing_off_disables_the_place` sets `places.status` from `active` to `paused`, [Place states](../atlas/place-states.md)), or by hand from Admin (`admin-place-listed-set`). A disabled place sells no vouchers and opens no bills: `consumer-voucher-buy` refuses with "This place can't sell vouchers" and `service-bill-open` with "This place can't take payments", so guests cannot spend their credit there until it is enabled again. Disabling moves no money and does not close the place; Google saying it is operating again never re-enables it. Closing is a separate, deliberate step.

## Close

Admin › Places › Credit Lines shows **Close place** on each open row of All places and of Closures › Places to check, behind a confirm that names what the place owes today, with a required note.

`admin-place-close` calls `admin_close_place` (`_shared/business/place-closure.ts`), which in one transaction:

- stamps `places.closed_at`, `closed_by` and `closed_note`;
- hides the place: the trigger `closed_place_stays_hidden` turns `active` into `paused` while `closed_at` is set, whoever writes it, and Enable answers 409 `place_closed`;
- answers the place's waiting guest reports as closed;
- sets both of Mesita's override switches on the place's settings, `admin_vouchers_off` (stops every voucher sale) and `admin_pay_off` (stops Pay Bill), so new voucher sales and new bills stop.

While `closed_at` is set those switches cannot change: `admin-place-offers-set` and the trigger `internal.place_settings_closed_guard` refuse any write (409 `place_closed`, "This place is closed. Reopen it before changing its sales."), so sales stay stopped. Bids obey the same gate: a closed place takes no new bid and cannot accept one ([Bids](../bids/overview.md)). Codes: `note_required`, `already_closed`, `not_found`.

## Reopen

A closed place's row shows **Reopen**, with a required note. `admin-place-reopen` calls `admin_reopen_place`, the one writer that clears `closed_at`, `closed_by` and `closed_note`, under the same locks the close takes, and records an `admin_operator_events` row with the closure's time and the note. The place stays hidden and both override switches stay as the close left them; staff enable the place and clear each switch afterwards. No money moves. A place whose refund ticket is open or being paid cannot reopen (409 `refund_live`): finish it, or cancel it while the place has not paid. Codes: `note_required`, `not_found`, `not_closed`, `refund_live`.

## The statement

`admin-place-closure-statement-get` (`admin_place_closure_statement`) answers, live and in the place's currency:

- what the place owes: every ledger entry and every open gift link (on the sender's row, `open_gift_cents`);
- purchases still being paid, shown apart and not owed;
- each guest with a non-zero balance.

The rows sum to the total. **Statement** is on every row of All places, with a CSV download.

## What a closing place owes

The statement's total: the credit its guests hold there at face value, MX$1 per credit (US$1 for a place that sells in dollars). Purchases still being paid are not part of it.

What the agreement says: the Credit Account makes guests' credit the place's debt ("Credit guests buy here is owed by your place"; "Credit already sold stays owed and honoured"), and so do the credit line terms. Neither names closing, and neither says the place pays Mesita when it closes. Asking the owner to pay is a request, and collecting it waits on [the lawyer's text](../credits/for-the-lawyer.md).

## Deleting a closed place

Delete archives a place for good ([Place states](../atlas/place-states.md)), so it waits for the guests. `place_archive` refuses a place whose guests still hold live credit (409 `credit_owed`) and one whose refund ticket is open or being paid (409 `refund_live`). Test-mode credit never blocks a delete.

## The checklist

1. **Check** that it closed for good ([Finding out](finding-out.md)).
2. **Close** it, with a note.
3. **Open its refund ticket** on Closures › Closed places, if it owes anything.
4. **Collect** from the place, then **pay each guest** ([The refund ticket](refund-ticket.md)).
5. **Delete** the place, once the ticket is completed, if it should leave the records staff search.
