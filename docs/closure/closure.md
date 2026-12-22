# Closing a place

Closing a place hides it from guests, stops every new sale there and keeps it stopped until staff reopen it. It moves no money, and Mesita refunds nobody. It is about the place, not its [Commerce account](../credit-lines/commerce-accounts.md): the account stays open, with its signature, its lines and its debt. Ending the account is a separate step that cannot be undone ([Terminate a Commerce account](../credit-lines/terminate-a-commerce-account.md)), and it does not close the place either: the two end apart ([Signals that a place stopped](signals.md#the-two-endings)). The credit its guests still hold there stays the place's debt to them, at face value.

## Disabled is not closed

A place is **disabled** automatically when Google stops reporting it as operating (the trigger `pulsing_off_disables_the_place` sets `places.status` from `active` to `paused`, [Place states](../places/place-states.md)), or by hand from Admin (`admin-place-listed-set`). A disabled place sells no vouchers and opens no bills: `consumer-voucher-buy` refuses with "This place can't sell vouchers" and `service-bill-open` with "This place can't take payments", so guests cannot spend their credit there until it is enabled again. Disabling moves no money and does not close the place; Google saying it is operating again never re-enables it. Closing is a separate, deliberate step.

## Close

Admin › Revisions › Approvals shows **Close place** on each open row of All places and of Closures › Places to check, behind a confirm that names what the place owes today, with a required note.

`admin-place-close` calls `admin_close_place` (`_shared/business/place-closure.ts`), which in one transaction:

- stamps `places.closed_at`, `closed_by` and `closed_note`;
- hides the place: the trigger `closed_place_stays_hidden` turns `active` into `paused` while `closed_at` is set, whoever writes it, and Enable answers 409 `place_closed`;
- answers the place's waiting guest reports as closed;
- sets both of Mesita's override switches on the place's settings, `admin_vouchers_off` (stops every voucher sale) and `admin_pay_off` (stops Pay Bill), so new voucher sales and new bills stop.

While `closed_at` is set those switches cannot change: `admin-place-offers-set` and the trigger `internal.place_settings_closed_guard` refuse any write (409 `place_closed`, "This place is closed. Reopen it before changing its sales."), so sales stay stopped. Bids obey the same gate: a closed place takes no new bid and cannot accept one ([Bids](../bids/overview.md)). Codes: `note_required`, `already_closed`, `not_found`.

## Reopen

A closed place's row shows **Reopen**, with a required note. `admin-place-reopen` calls `admin_reopen_place`, the one writer that clears `closed_at`, `closed_by` and `closed_note`, under the same locks the close takes, and records an `admin_operator_events` row with the closure's time and the note. The place stays hidden and both override switches stay as the close left them; staff enable the place and clear each switch afterwards. No money moves. Its guests' credit works again once the place is enabled and Pay Bill is switched on. Codes: `note_required`, `not_found`, `not_closed`.

## The statement

`admin-place-closure-statement-get` (`admin_place_closure_statement`) answers, live and in the place's currency:

- what the place's open Commerce account owes: every ledger entry and every open gift link (on the sender's row, `open_gift_cents`);
- purchases still being paid, shown apart and not owed;
- each guest with a non-zero balance.

The rows sum to the total. **Statement** is on every row of All places, with a CSV download.

## What a closing place owes

The statement's total: the credit its guests hold there at face value, MX$1 per credit (US$1 for a place that sells in dollars). Purchases still being paid are not part of it.

What the agreement says: the Commerce account's terms make guests' credit the place's debt ("Credit guests buy here is owed by your place"; "Credit already sold stays owed and honoured"), and so do the balance limit terms. Neither names closing. What a closing place must do about it is a question for [the lawyer](../credits/for-the-lawyer.md); closing collects nothing and pays nobody back. A closed place whose Commerce account was also terminated still owes that debt, can still [pay it](../credit-lines/pay-the-debt.md), and can be sent [to collection](../credit-lines/collection.md).

## Deleting a closed place

Delete archives a place for good ([Place states](../places/place-states.md)). `place_archive` refuses it twice over:

- 409 `credit_owed` while guests hold live credit in any of its Commerce accounts, or a terminated account is not settled. Test-mode credit never blocks a delete.
- 409 `credit_account_signed` for a place that ever signed a Commerce account, even after every debt is paid: it is a party to a contract with Mesita and its guests. Admin says "This place signed a Commerce account, so it is never deleted. Close it instead: it is hidden and sells nothing."

Such a place stays closed and hidden.

## The checklist

1. **Check** that it closed for good ([Finding out](finding-out.md)).
2. **Close** it, with a note.
3. **Delete** it, only if it never signed a Commerce account and should leave the records staff search. Otherwise it stays on Closures › Closed places.
