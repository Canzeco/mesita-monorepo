# The guest's side

Everything a guest sees around a reservation outside the Reserve page: the Reserve button on a place, the Me › Reservations list, a reservation's own page, and how those screens follow the agent's calls live. The phone app (`apps/mobile`) books, and so will [Mesita Go](../future/go-reservations.md) once its door opens: the request is the same and shows in both. The guest web at mesita.ai is browse-only: its Reserve opens one of the two ([Guest web](../guest-web/README.md)).

The rest of the guest's side has its own topics: [The Reserve page](reserve-page.md), [The monthly cap and cancels](reservation-cap.md), [The calendar feed](calendar-feed.md), and the rows and pushes in [Notifications](../notifications/README.md).

## The Reserve button

The place screen (the shared `@mesita/place-profile` package, drawn on the phone by `features/place/screens/offer-row.tsx`) ends in solid buttons: **Reserve** (black) over **Buy Bonus** (green; **Prepay** on the web, MESITA-8176). Reserve shows only where the place takes bookings ([The place's side](place-side.md)); Buy Bonus belongs to [Vouchers](../vouchers/README.md). A place with neither draws no row. The buttons stand still: one word on its colour with a glyph. The button's spoken label names the next times worth asking for (every half hour from 30 minutes to 24 hours ahead, inside the place's hours, never 00:00–06:00; `lib/reserve-times.ts`). A tap opens the Reserve page.

**Your table, everywhere.** While the guest holds a live table at a place (pending or confirmed, time still ahead), every red Reserve button there (the place screen, Home's and Saved's cards) reads the table's status word (Pending, Calling or Confirmed) and is a shortcut to that table's ticket, the soonest one (`reserveHref`, MESITA-7157). On the place screen, when that button has the row to itself, it adds the day and time ("Confirmed · Thu, Dec 17, 7:30 PM", MESITA-7256); a card never does. A cancelled, declined or past table gives Reserve back. One read feeds all of them: `useLiveTables` in `features/reservations/queries.ts`, the guest's upcoming list, kept 60 seconds, signed in only. A failed read leaves every button plain Reserve. A cancelled, declined or expired table frees the button.

## The list

A guest's reservations are **Me › Reservations** (`/me/reservations`), their own page in Tickets' rows, not a Tickets filter ([Ticket pages](../tickets/ticket-steps.md#where-the-tickets-live)); Me's Reservations tile opens it. It has four tabs in Tickets' bar (Pato, MESITA-7234), opening on Upcoming; `?tab=` names one: **Upcoming**, the next table first, at the left; **Past**, every table that ended, however it ended; **Calendar**, connecting Google, Apple or Outlook, the rows Integrations has (never a month to read, MESITA-7256); **Limits**, how many of the month's reservations are left, and what counts ([The monthly cap](reservation-cap.md)). There is no Bookings page: `/me/bookings` and `/reservations` forward to Me › Reservations, and the old calendar addresses to Me › Settings › Integrations ([The calendar feed](calendar-feed.md)).

A row says the place, the people, the day and time, and the status. Two groups: **Upcoming** until the status is final, so a confirmed table stays there through the four hours after its time, then **Past**, for every table that ended, however it ended (Completed, Declined, Cancelled or Expired). A place has at most one upcoming table per guest. A table that waits for the guest (offered times, a change the place asks) leads the list and says **Answer**.

## A reservation's page

`/reservations/<id>` (`features/reservations/screens/reservation-screen.tsx`) wears the one ticket design: the card with the time, the note ("Your table is booked. Give your name when you arrive."), the day, people, the name it is under and reference code (a tap copies it), then **What happened** (`reservationEvents` in `notes.ts`). An event the server keeps no time for, like each call, shows none. At most two buttons follow, by the moment:

| Moment | Under the card | Buttons |
| --- | --- | --- |
| Pending or Calling | What happened | Cancel reservation, which also offers Ask for another time |
| The place offered times | **Pick a time**: the offered times, the first one chosen, and the deadline to answer | Take 8:00 PM · Cancel reservation |
| Confirmed, still ahead | What happened | Add to calendar (until one reads the feed) · Change or cancel |
| The place asks a change | What it asks, in the place's words, and that the table stays until the guest answers | Accept 9:00 PM · Keep 8:30 PM |
| Completed or Cancelled | What happened | Book again |
| Declined | What happened | Try another time |
| Expired | What happened | Try again |

- **Take** confirms the chosen time at once (`consumer-reservation-confirm`), with no call needed.
- **Accept** moves the table; **Keep** leaves it and Mesita tells the place.
- **I saw it**, a link on a confirmed table told in the app only, says the news was read.
- **The place's name** in the header opens the place. A table that ended without one (Declined, Cancelled, Expired), or that waits for the guest, shows no code.

**Cancel** asks first ("Yes, cancel it" · "Keep it") and is instant (`consumer-reservation-cancel`). **Ask for another time**, inside Cancel reservation and Change or cancel, opens "Move your table" (`/reservations/<id>/reschedule`, `reschedule-screen.tsx`), which sends only what the guest changed: time, party or note (`rescheduleChanges` in `features/reservations/api.ts`). With nothing changed its button waits, so an unchanged move never puts a confirmed table back to pending. A reschedule goes through `consumer-reservation-update` and asks the place again ([The paths, end to end](paths-end-to-end.md)).

Times are on the place's clock, written as the guest's language writes them ("8:30 PM").

## Mesita never phones the guest

The news always comes in the app, with a push; Reserve asks no phone and no choice. No call follows, not even when the place cancels a confirmed table (Pato, 2026-12-17, MESITA-7235). A booking from an older build that asks for a call is told in the app too. The calls are built and switched off: [Calls to guests](../future/guest-calls.md).

## What the guest reads

One status from the shared ticket catalog: Pending · Calling · Confirmed · Declined · Cancelled · Expired · Completed ([The reservation ticket](ticket.md)). What a status does not say is the note under it (`features/reservations/notes.ts`): the place offered other times, the old table holds during a move, the next try is parked until a time, the place cancelled. A ticket that ended with no table says why, one sentence per stored reason (`end_reason`, `bookings.note.end`): the place has no number, test mode with no phone to call, reservations off there, a failure on Mesita's side, time ran out, nobody answered, nobody who takes reservations answered, a wrong number, an unclear answer, no offered time picked, or the picked time already taken. An older ticket without a reason reads "No table was booked." After a call with no answer the note says the place did not pick up and when Mesita calls again. A guest who cancels a confirmed table reads that Mesita tells the restaurant; one who cancels a request does not, since no call is made.

**A confirmed table shows the time the place booked**, which can differ from the one asked: when the place offers another time inside the guest's window (How flexible?), a1 takes it and the ticket's `reserved_at` moves to it. Every surface reads `reserved_at`; the asked time is not kept. When a1 accepted terms for the guest (a time limit at the table, a tolerance), the confirmed note reads "Their terms: …" in the place's words (`confirmed_terms`).

## The screens follow the calls live

Every write that changes what the guest sees (the status, a booking call starting or ending, the time, an offer, a change the place asked) tells the guest's Realtime topic `{ kind: "reservation", id }`. The phone's root layout listens (`features/reservations/live.ts`) and re-reads every reservation query at once, so a call shorter than a minute still shows Calling and then its result. A new booking tells the guest the same way. The event carries only the kind and the id; the status always comes from the server's re-read. The nudge runs in the background (`tellGuestSoon` in `_shared/reservations/reservation-doc.ts`), so no write waits on it. It goes out only while the `realtime` flag is on, and it is off today, so the timed reads below are what moves the screens. How the channel works: [Realtime](../realtime/README.md).

Two moves come from the clock alone, with no write and no event: a pending table whose time passed reads Expired, and a confirmed one reads Completed four hours after its time. An open screen shows them by itself: `useNow` reads the clock on focus, on return to the front and every minute. While no live channel is open, the Reserve page and a reservation's page read again every 10 seconds as long as the place has not answered (`BOOKING_POLL_MS`).

**No web guest app.** A guest books and follows reservations only in the phone app; mesita.ai is browse-only ([Guest web](../guest-web/README.md)). Do not build a web guest app.
