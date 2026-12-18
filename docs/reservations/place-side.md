# The place's side: one switch, one number

A place does almost nothing to take reservations through Mesita: it keeps answering its phone. The only settings are one switch (does it take table requests?) and one number (which phone Mesita's agent dials). The place never installs anything; it can read the tables booked through Mesita, and only those, on Mesita Business › Activity › Reservations ([Activity](../business-app/monitor.md)); Mesita's agent phones it to book, move or release a table, and the place can phone Mesita's line to cancel or change one ([Voice agent](../voice-agent/README.md)).

## When Reserve is on

Reserve is on only when **both** hold (`_shared/reservations/place-reservable.ts`; the place screen draws the button by the same rule, `isReservable` in `packages/place-profile/src/lib/place-profile-actions.ts`):

1. **The switch**, `place_settings.reservations_enabled`, is not false. Only an explicit false turns it off.
2. **A number to dial**: the place's own Reservations phone (`reservation_target`), else Google's phone (`phone`). Clearing both turns Reserve off without touching the switch.

**And only at a listed place.** Deleting a place (`archived`) or Google closing it (`paused`) leaves the switch and number as they were, so the server read (`readReservable`) also asks that the place be active and have no `closed_at` (`isListed`). A guest holding a stale place id gets `reservations_off`, and a booking call already queued ends the ticket instead of ringing a closed business. The place-side notices (an offer taken, offers released, a change declined, a cancel) check `isListed` too and are skipped once the place is gone.

`reservation_channel` is an old column that decides nothing.

## Where the owner sets it

In Mesita Business, on the place's **General** page, the card **Reservations and visibility** (`apps/web-business/src/app/(console)/places/[id]/reservations/ReservationsPanel.tsx`; the old `/places/<id>/reservations` address lands on General's `#reservations`). The phone's Business side has the same rows (`apps/mobile/business/src/features/business/screens/general-screen.tsx`). Both save through `business-place-update`:

- **Table requests**: the switch, On or Off with one grey line under it. It saves the moment it flips, as the operator's answer, so a later Enrich never reopens or closes bookings.
- **Booking phone**: the number Mesita dials, with Change (or Add). A typed number is stored in E.164 form; ten bare digits read as a Mexican number (`reservationPhone` in `_shared/places/place-update.ts`). **Use Google's number** clears the own number so Google's is used.

Business draws the switch On only when the column is `true`; a place whose switch was never written reads Off there, though the server's rule above treats it as on. In practice Create always writes it. How owners run a place as a whole: [Business app](../business-app/README.md).

## New places lean Off

Create seeds the switch once (`decideReservations` in `_shared/reservations/infer-place-reservations.ts`), because most places in Monterrey are walk-in:

1. Google's own `reservable` answer, when it gives one.
2. Else On when the listing links OpenTable or Resy.
3. Else the Create model's explicit yes (`reservations_likely`).
4. Else Off.

After that the owner or an operator decides. How a place enters Mesita: [Creation](../creation/README.md).

## The doors that refuse an Off place

`consumer-reservation-create` and `consumer-reservation-update` refuse a place that is off with 409 `reservations_off`, before anything is written. The booking call reads the same rule before every dial (`runIntents` in `_shared/reservations/call-legs.ts`) and ends the ticket with the note "Reservations is off — not calling".

## The place's time zone

Each place has one zone, `places.timezone`, stamped by Create and Enrich from Google; without it, a guess from the longitude, then Mexico City (`_shared/core/local-time.ts`). It decides the time the guest picks, the day and hour the agents say, when calls may ring, retries, the 00:00–06:00 ban, and the per-place daily call count. Only the guest's monthly cap uses Mexico City's month instead.

## What the place learns

Mesita remembers how each place handles bookings so the agent does not ask again: [Place notes](place-notes.md).
