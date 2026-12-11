# The guest's side

Everything a guest sees around a reservation outside the Reserve page: the Reserve button on a place, Bookings, a reservation's own page, and how those screens follow the agent's calls live. Only the phone app (`apps/mobile`) books. The guest web at mesita.ai is browse-only: its Reserve opens the app ([Guest web](../guest-web/README.md)).

The rest of the guest's side has its own topics: [The Reserve page](reserve-page.md), [The monthly cap and cancels](reservation-cap.md), [The calendar feed](calendar-feed.md), and the rows and pushes in [Notifications](../notifications/README.md).

## The Reserve button

The place screen (the shared `@mesita/place-profile` package, drawn on the phone by `features/place/screens/offer-row.tsx`) ends in one row of solid buttons: **Reserve** (red) · **Buy Credits** (green) · **Bid Credits** (blue). Reserve shows only where the place takes bookings ([The place's side](place-side.md)); the other two belong to [Vouchers](../vouchers/README.md) and [Bids](../bids/README.md). A place with none of the three draws no row. The buttons stand still: one word on its colour with a glyph. The button's spoken label names the next times worth asking for (every half hour from 30 minutes to 24 hours ahead, inside the place's hours, never 00:00–06:00; `lib/reserve-times.ts`). A tap opens the Reserve page.

**Your table, everywhere.** While the guest holds a live table at a place (pending or confirmed, time still ahead), the place's Reserve button reads **Booking** or **Booked** and the time, and opens the Reserve page on Your table. On Home's and Saved's cards the red Reserve button reads the table's status word (Pending, Calling or Confirmed) instead. One read feeds all of them: `useLiveTables` in `features/reservations/queries.ts`, the guest's upcoming list, kept 60 seconds, signed in only. A failed read leaves every button plain Reserve. A cancelled, declined or expired table frees the button.

## Bookings

**Bookings** is the first tile of Me (`/me/bookings`, under Me's back header), headed "Reservations", with three chips: **Calendar**, **Upcoming** (the default) and **Past**. `?half=calendar` or `?half=past` opens it on that chip; the old addresses `/reservations`, `/me/reservations` and `/me/calendar` forward there. Signed out, Me shows the sign-in instead.

Upcoming and Past are two reads of `consumer-reservations-list`, the newest 100 rows each. A row is filed by its own status: it stays Upcoming until the status is final, so a confirmed table stays Upcoming and Confirmed through the four hours after its time, then moves to Past as Completed. Code: `features/reservations/screens/list-screen.tsx` and `halves.tsx`. The Calendar chip is [the calendar feed](calendar-feed.md).

## A reservation's page

`/reservations/<id>` (`features/reservations/screens/reservation-screen.tsx`) is one ticket box: the place's photo and name, the day, time and party, the status, a stepper (Pending → Calling → Confirmed → Completed) while the table is on its way, the note under the status, and the reference code (tap to copy). Under it, depending on the moment:

- **Offered times.** While the place's counter-offer is open, each offered time is a button; one tap confirms that time (`consumer-reservation-confirm`), with no call needed.
- **The place asks a change.** When a place called Mesita to move a confirmed table, the page shows the new time or party with **Accept** and **Decline**. Accept moves the table; Decline keeps it and Mesita tells the place.
- **Got it — confirm in app.** A confirmed table whose guest chose app-only news offers this acknowledgement.
- **Keep in your calendar**, on a confirmed table still ahead ([The calendar feed](calendar-feed.md)).
- **Actions:** View place; Book again once it is over; **Reschedule** and **Cancel reservation** while the table is still the guest's. Cancel asks first ("Yes, cancel it" · "Keep it").

**Cancel** is instant (`consumer-reservation-cancel`). **Reschedule** opens "Move your table" (`/reservations/<id>/reschedule`, `reschedule-screen.tsx`), which sends only what the guest changed: time, party or note (`rescheduleChanges` in `features/reservations/api.ts`). With nothing changed its button waits, so an unchanged move never puts a confirmed table back to pending. A reschedule goes through `consumer-reservation-update` and asks the place again ([The paths, end to end](paths-end-to-end.md)).

## What the guest reads

One status from the shared ticket catalog: Pending · Calling · Confirmed · Declined · Cancelled · Expired · Completed ([The reservation ticket](ticket.md)). What a status does not say is the note under it (`features/reservations/notes.ts`): the place offered other times, the old table holds during a move, the next try is parked until a time, the place cancelled.

**A confirmed table shows the time the place booked**, which can differ from the one asked: when the place offers another time inside the guest's window (How flexible?), a1 takes it and the ticket's `reserved_at` moves to it. Every surface reads `reserved_at`; the asked time is not kept. When a1 accepted terms for the guest (a time limit at the table, a tolerance), the confirmed note reads "The place's terms: …" in the place's words (`confirmed_terms`).

## The screens follow the calls live

Every write that changes what the guest sees (the status, a booking call starting or ending, the time, an offer, a change the place asked) tells the guest's Realtime topic `{ kind: "reservation", id }`. The phone's root layout listens (`features/reservations/live.ts`) and re-reads every reservation query at once, so a call shorter than a minute still shows Calling and then its result. A new booking tells the guest the same way. The event carries only the kind and the id; the status always comes from the server's re-read. The nudge runs in the background (`tellGuestSoon` in `_shared/reservations/reservation-doc.ts`), so no write waits on it. How the channel works: [Realtime](../realtime/README.md).

Two moves come from the clock alone, with no write and no event: a pending table whose time passed reads Expired, and a confirmed one reads Completed four hours after its time. An open screen shows them on its next read. While no live channel is open, the Reserve page and a reservation's page read again every 10 seconds as long as the place has not answered (`BOOKING_POLL_MS`).

**Tombstone.** The web guest app (`apps/web-consumer`) was deleted on 2026-12-07; the phone does everything it did. Do not rebuild it.
