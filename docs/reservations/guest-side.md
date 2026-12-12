# The guest's side

Everything a guest sees around a reservation outside the Reserve page: the Reserve button on a place, the list inside Tickets, a reservation's own page, and how those screens follow the agent's calls live. Only the phone app (`apps/mobile`) books. The guest web at mesita.ai is browse-only: its Reserve opens the app ([Guest web](../guest-web/README.md)).

The rest of the guest's side has its own topics: [The Reserve page](reserve-page.md), [The monthly cap and cancels](reservation-cap.md), [The calendar feed](calendar-feed.md), and the rows and pushes in [Notifications](../notifications/README.md).

## The Reserve button

The place screen (the shared `@mesita/place-profile` package, drawn on the phone by `features/place/screens/offer-row.tsx`) ends in one row of solid buttons: **Reserve** (red) · **Buy Credits** (green) · **Bid Credits** (blue). Reserve shows only where the place takes bookings ([The place's side](place-side.md)); the other two belong to [Vouchers](../vouchers/README.md) and [Bids](../bids/README.md). A place with none of the three draws no row. The buttons stand still: one word on its colour with a glyph. The button's spoken label names the next times worth asking for (every half hour from 30 minutes to 24 hours ahead, inside the place's hours, never 00:00–06:00; `lib/reserve-times.ts`). A tap opens the Reserve page.

**Your table, everywhere.** While the guest holds a live table at a place (pending or confirmed, time still ahead), the place's Reserve button reads **Booking** or **Booked** and the time, and opens the Reserve page on Your table. On Home's and Saved's cards the red Reserve button reads the table's status word (Pending, Calling or Confirmed) instead. One read feeds all of them: `useLiveTables` in `features/reservations/queries.ts`, the guest's upcoming list, kept 60 seconds, signed in only. A failed read leaves every button plain Reserve. A cancelled, declined or expired table frees the button.

## The list

A guest's reservations are the **Reservations** filter of Me › Tickets ([Ticket pages](../tickets/ticket-steps.md#where-the-tickets-live)); Me's Reservations tile opens it. There is no Bookings page: `/me/bookings`, `/me/reservations` and `/reservations` forward to the filter, and the old calendar addresses to Me › Settings › Integrations ([The calendar feed](calendar-feed.md)).

A row says the place, the people, the day and time, and the status. It stays under **Now** until the status is final, so a confirmed table stays there through the four hours after its time and then moves to **Earlier** as Completed. A table that waits for the guest (offered times, a change the place asks) leads the list and says **Answer**.

## A reservation's page

`/reservations/<id>` (`features/reservations/screens/reservation-screen.tsx`) wears the one ticket design: the steps, the card with the time, the note, the day, people and reference code (with a copy button), then **What happened** (`reservationEvents` in `notes.ts`). An event the server keeps no time for, like each call, shows none. At most two buttons follow, by the moment:

| Moment | Under the card | Buttons |
| --- | --- | --- |
| Pending or Calling | Ask for another time | Cancel reservation |
| The place offered times | **Pick a time**: the offered times, the first one chosen, and the deadline to answer | Take 20:00 · Cancel reservation |
| Confirmed, still ahead | In your calendar, once one reads the feed | Add to calendar (until then) · Change or cancel |
| The place asks a change | What it asks, the old value over the new, in the place's words | Accept 21:00 · Keep 20:30 |
| Completed or Cancelled | | Book again |
| Declined | | Try another time |
| Expired | | Try again |

- **Take** confirms the chosen time at once (`consumer-reservation-confirm`), with no call needed.
- **Accept** moves the table; **Keep** leaves it and Mesita tells the place.
- **I saw it**, a link on a confirmed table whose guest chose app-only news, says the news was read.
- **View place** is always a link at the end.

**Cancel** asks first ("Yes, cancel it" · "Keep it") and is instant (`consumer-reservation-cancel`). **Ask for another time**, also inside Change or cancel, opens "Move your table" (`/reservations/<id>/reschedule`, `reschedule-screen.tsx`), which sends only what the guest changed: time, party or note (`rescheduleChanges` in `features/reservations/api.ts`). With nothing changed its button waits, so an unchanged move never puts a confirmed table back to pending. A reschedule goes through `consumer-reservation-update` and asks the place again ([The paths, end to end](paths-end-to-end.md)).

Times are 24-hour, on the place's clock.

## What the guest reads

One status from the shared ticket catalog: Pending · Calling · Confirmed · Declined · Cancelled · Expired · Completed ([The reservation ticket](ticket.md)). What a status does not say is the note under it (`features/reservations/notes.ts`): the place offered other times, the old table holds during a move, the next try is parked until a time, the place cancelled.

**A confirmed table shows the time the place booked**, which can differ from the one asked: when the place offers another time inside the guest's window (How flexible?), a1 takes it and the ticket's `reserved_at` moves to it. Every surface reads `reserved_at`; the asked time is not kept. When a1 accepted terms for the guest (a time limit at the table, a tolerance), the confirmed note reads "The place's terms: …" in the place's words (`confirmed_terms`).

## The screens follow the calls live

Every write that changes what the guest sees (the status, a booking call starting or ending, the time, an offer, a change the place asked) tells the guest's Realtime topic `{ kind: "reservation", id }`. The phone's root layout listens (`features/reservations/live.ts`) and re-reads every reservation query at once, so a call shorter than a minute still shows Calling and then its result. A new booking tells the guest the same way. The event carries only the kind and the id; the status always comes from the server's re-read. The nudge runs in the background (`tellGuestSoon` in `_shared/reservations/reservation-doc.ts`), so no write waits on it. How the channel works: [Realtime](../realtime/README.md).

Two moves come from the clock alone, with no write and no event: a pending table whose time passed reads Expired, and a confirmed one reads Completed four hours after its time. An open screen shows them by itself: `useNow` reads the clock on focus, on return to the front and every minute. While no live channel is open, the Reserve page and a reservation's page read again every 10 seconds as long as the place has not answered (`BOOKING_POLL_MS`).

**Tombstone.** The web guest app (`apps/web-consumer`) was deleted on 2026-12-07; the phone does everything it did. Do not rebuild it.
