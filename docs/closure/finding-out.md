# Finding out a place closed

Mesita hears that a place closed from Google, from its guests, or from its owner. None of them closes the place: Google's word hides it, a guest's report only lists it, and a staff member decides. Both lists meet on Admin › Revisions › Approvals › Closures › **Places to check**.

## Google says so

Every build and every Fast Update reads Google's `business_status`. When it turns `CLOSED_TEMPORARILY` or `CLOSED_PERMANENTLY`, the trigger `pulsing_off_disables_the_place` sets `places.status` from `active` to `paused`: the place is **disabled**, hidden from guests, selling nothing ([Place states](../places/place-states.md)). Its guests' credit stays valid and no money moves. Google is sometimes wrong, and Google saying the place operates again never re-enables it: a person does.

## A guest says so

On the phone, a Mesita place's three dots hold **Report**: the guest picks what is wrong and can add a note. **Closed for good** is the one this page is about; it calls `consumer-place-report` with `problem: "closed"` (`_shared/places/place-reports.ts`). The other choices wait on Reports only and never list a place here. The rules:

- One waiting report per guest and place (a `place_closed` row in `reports`, [Reports](../admins/reports.md)); a second is the first. Once answered, the guest can report it again.
- At most 20 reports an hour per guest, of every kind: `too_many_reports`.
- The test guest's report is not stored.
- A report hides nothing and closes nothing, however many there are. Enough of them put the place first on Signals, and can tell its owner once, behind a flag that is off ([Signals that a place stopped](signals.md)).

The guest web has no sign-in on a place, so it has no report row.

## What staff do

Places to check (`admin-closures-list`) lists every place not closed and not deleted that a guest reported or Google calls closed: how many reports and since when, Google's word, and what its guests hold there. For each one, look at Google Maps and call or message the owner.

- **Still open.** Press **Still open** (`admin-closed-reports-dismiss`): the waiting reports are answered and leave the list. If Google disabled the place, enable it from Multiple Places or the place's Admin tab (`admin-place-listed-set`). A place Google still calls closed stays on the list until Google changes its word.
- **Closed for a while.** Leave it disabled. Its guests' credit stays valid.
- **Closed for good.** Press **Close place** and follow [Closing a place](closure.md). Closing answers its waiting reports.

Nothing stores which writer disabled a place. One with Google's word against it was most likely Google's; one Google calls operating was switched off by hand.
