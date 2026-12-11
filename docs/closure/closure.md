# Closing a place

Closing a place stops every new sale there and keeps it stopped until staff reopen it. It moves no money: the refunds and the bill to the owner are separate steps staff take afterwards, following the checklist below. A closed place owes Mesita, in money, the credit its guests still hold there at face value.

## Disabled is not closed

A place is **disabled** automatically when Google stops reporting it as operating (the trigger `pulsing_off_disables_the_place` sets `places.status` from `active` to `paused`, [Place states](../atlas/place-states.md)), or by hand from Admin (`admin-place-listed-set`). A disabled place sells no vouchers and opens no bills: `consumer-voucher-buy` refuses with "This place can't sell vouchers" and `service-bill-open` with "This place can't take payments", so guests cannot spend their credit there until it is enabled again. Disabling moves no money and does not close the place; Google saying it is operating again never re-enables it. Closing is a separate, deliberate step.

## Close

Admin › Manage › Credit lines › All places shows **Close place** on each open row, behind a confirm that names what the place owes today, with a required note.

`admin-place-close` calls `admin_close_place` (`_shared/business/place-closure.ts`), which in one transaction:

- stamps `places.closed_at`, `closed_by` and `closed_note`;
- sets both of Mesita's override switches on the place's settings, `admin_vouchers_off` (stops every voucher sale) and `admin_pay_off` (stops Pay Bill), so new voucher sales and new bills stop.

While `closed_at` is set those switches cannot change: `admin-place-offers-set` and the trigger `internal.place_settings_closed_guard` refuse any write (409 `place_closed`, "This place is closed. Reopen it before changing its sales."), so sales stay stopped. Bids obey the same gate: a closed place takes no new bid and cannot accept one ([Bids](../bids/overview.md)). Codes: `note_required`, `already_closed`, `not_found`.

## Reopen

A closed place's row shows **Reopen**, with a required note. `admin-place-reopen` calls `admin_reopen_place`, the one writer that clears `closed_at`, `closed_by` and `closed_note`, under the same locks the close takes, and records an `admin_operator_events` row with the closure's time and the note. Both override switches stay as the close left them, so the place still sells nothing; staff clear each afterwards with `admin-place-offers-set`. No money moves. Codes: `note_required`, `not_found`, `not_closed`.

## The statement

`admin-place-closure-statement-get` (`admin_place_closure_statement`) answers, live and in the place's currency:

- what the place owes: every ledger entry and every open gift link (on the sender's row, `open_gift_cents`);
- purchases still being paid, shown apart and not owed;
- each guest with a non-zero balance.

The rows sum to the total. **Statement** is on every row of All places, with a CSV download. On a closed place each guest row also has **Refund** ([The closure refund](closure-refund.md)).

## What a closing place owes

The statement's total: the credit its guests hold there at face value, MX$1 per credit (US$1 for a place that sells in dollars). Purchases still being paid are not part of it.

What the agreement says: the Credit Account makes guests' credit the place's debt ("Credit guests buy here is owed by your place"; "Credit already sold stays owed and honoured"), and so do the credit line terms. Neither names closing, and neither says the place pays Mesita when it closes. Billing the owner is a request, and collecting it waits on the lawyer's text.

## The checklist

When a place stops trading, staff work it in order:

1. **Find out.** The place shows as disabled (the daily check, [Staff procedures](procedures.md)), the owner writes, or a guest complains.
2. **Ask the owner.** Still open: enable it again. Closed for a while: leave it disabled; its guests' credit stays valid. Closed for good: go on.
3. **Close** on Admin › Manage › Credit lines › All places, with a note.
4. **Download the statement** (Statement › Download CSV).
5. **Refund each guest** with Refund on each guest's row: the unspent money they paid goes back to their card, and the bonus is cancelled, not paid.
6. **Tell each guest**, from staff: the place closed and the amount is going back to their card.
7. **Bill the owner.** Send the statement and ask for payment.
8. **Record it.** Who was refunded, how much, and what the place paid.

Credit a guest received from another guest is not covered by step 5; it goes back to the sender ([Staff procedures](procedures.md)).
