# Signals that a place stopped

A place does not always tell Mesita it closed, or that it stopped taking credits. Mesita collects two signals, shows them to staff, and does nothing by itself: no signal ends a Commerce account, closes a place or moves money (Pato, 2026-12-22, MESITA-7658).

## The two endings

A place and its [Commerce account](../credit-lines/commerce-accounts.md) end apart.

- **The Commerce account ends** ([Terminate](../credit-lines/terminate-a-commerce-account.md)): it sells nothing more, its guests' credit locks and the place owes it. **The place stays on Mesita**: its profile, Premier and reservations keep working, its owner and team keep their seats.
- **The place ends**: its owner removes it from Mesita Business ([Removing a place](../managers/joining-and-handing-over.md#removing-a-place)), or staff close it ([Closing a place](closure.md)). Neither ends a Commerce account.

The order is **Commerce first, then Remove**: an owner removes a place only when it never had a Commerce account, or its account is settled.

## The signals

| Signal | Where it comes from | Counted as |
| --- | --- | --- |
| **Reported closed** | A guest, on a place's three dots › Report › Closed for good (`place_closed`, [Finding out](finding-out.md)) | Distinct guests with a waiting report in the window |
| **Not accepting credits** | A guest, in Tickets › The place didn't take my credits (`credits_not_accepted`, [Reports](../admins/reports.md)) | Distinct guests with a waiting report in the window |
| **Google says closed** | Google's `business_status`, read on every build and Fast Update | Yes or no |

**The threshold** is two numbers on Admin › Settings › Pricing, the Money card: **Guests who reported** (default 3, 1 to 50) and **Within (days)** (default 30, 1 to 365), the keys `closure_report_guests` and `closure_report_days` of `app_config.money_config`. The database reads them in `internal.place_signal_threshold`. A place is **over** when either guest signal reaches that many distinct guests in that many days.

Google's word still disables the place at once, as before ([Closing a place](closure.md#disabled-is-not-closed)): it hides the place and ends nothing.

## What staff see

Admin › Revisions › Approvals › **Signals** (`?tab=signals`, `admin-place-signals-list`, SQL `admin_place_signals`): one table of every place that has a Commerce account and a signal, and is neither deleted nor closed by Mesita. Each row: the place, its signal, how many guests reported and since when, what its guests hold there, and its Commerce state. Places over the threshold come first.

**Review** opens the facts and Mesita's actions:

- **Dismiss reports**, with a required note (`admin-closed-reports-dismiss` with `signal`): the waiting reports of that kind are answered and the place leaves the list. Google's word cannot be dismissed; it leaves when Google changes it.
- **Stop voucher sales**, with a note (`admin-place-offers-set`, Mesita's Vouchers switch): no new credit is sold; guests keep spending what they hold. Shown only while the account is open and the switch is on.

Nothing here terminates. The dialog says where that will be: **Terminate** under All places, once the flag `commerce_terminate` is on ([Terminate a Commerce account](../credit-lines/terminate-a-commerce-account.md)). A place that closed for good is closed from [Closures](../admins/credit-lines-and-people.md#the-closures-tab).

## Telling the owner

Built, and **off** (flag `place_signal_notice`). While it is off no owner is told anything.

When it is on, the report that takes a place to the threshold writes one row in the owner's Me › Notifications (`place_reported`): "Guests reported your place as closed." or "Guests reported your place as not accepting credits." Once per place and signal in the window (`place_signal_notices`), to the owner only, only for a place with a Commerce account, and with no push. Tapping it opens Business › Places. There, on the web and the phone, the place's row says the same sentence and holds **We're open** (`business-my-places-get` answers `reported` while a notice waits). The button calls `business-place-signal-answer` (owner or editor), which stamps the answer on the notice. Staff read it on Signals. The answer changes nothing else.

## When the place never tells Mesita

1. Guests report it, or Google calls it closed. Google's word hides it at once; reports change nothing.
2. At the threshold it is first on Signals. With the notice on, its owner is asked once.
3. Staff check: Google Maps, a call to the place. Still open: dismiss the reports. Unsure: stop voucher sales, so the debt stops growing.
4. Gone for good: staff close the place ([Closing a place](closure.md)), which hides it and stops every sale. Its Commerce account stays open with its debt until Terminate is switched on; then staff end it, the guests' credit locks and the place owes it ([Pay the debt](../credit-lines/pay-the-debt.md), [In collection](../credit-lines/collection.md)).
