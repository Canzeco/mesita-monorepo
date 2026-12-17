# A reservation's calls

A reservation is a chain of calls: a1 books the table with the place, short notices keep the place in step when something moves or is cancelled, and the guest is told in the app. **Mesita calls no guest** (Pato, 2026-12-17, MESITA-7235): `guestCalls.open` in `_shared/reservations/guest-calls.ts` is off. This page lists every call a reservation can make, when each rings, how many tries it gets, and what happens when it runs out, and then the statuses a reservation reads. How the reservation itself is asked for, capped and shown is [Reservations](../reservations/README.md).

Each kind of call is a **leg** of the ticket with its own state and log: the booking leg, the guest-call leg (callback), the notice leg and the reminder leg. A run places one call and parks the leg with the time of its next try; `cron-reservations-retry` wakes it every minute, because an Edge Function cannot sleep that long. How the result of each call comes back is [How a call ends](how-a-call-ends.md).

## The steps

| Step | What happens | Timing and limits | When it runs out |
| --- | --- | --- | --- |
| **1 · Booking** | a1 phones the place. Its verdicts: `confirmed` · `counter_offer` · `declined` · `unreachable` (a person answered, nobody who books) · `wrong_number` · `machine` (menu, recording, voicemail, hold music or a silent line, no person; a1 hangs up without a message) | [The retry protocol](retry-protocol.md): now and 15 minutes later when the place is open; now, 30 minutes after it opens and 15 minutes later when it is closed. Nothing rings at or after the table's time | Ends Cancelled, because the place did not answer, and the guest is told |
| **2 · Other times** | The place offered other times; the guest picks in the app. Picking one of the place's own times confirms on the spot and queues one `offer_taken` notice in the same write, so a double tap or a race queues it once: a1 tells the place which time was taken under the name on the reservation and that the other times can go (only those not taken, `offersNotTaken` in `call-launch-gates.ts`). That keeps the promise of a1's counter-offer close, «Mesita les confirma en unos minutos». The notice rings only while the table is still confirmed (`noticeGate`); a move or cancel first marks it skipped, and a cancel replaces it with the cancellation notice. Asking for a new time calls the place again | At most 2 rounds; each round gets fresh tries | Nobody picks in time (30 minutes before the latest offered time): a1 tells the place to release them (`offer_release`), the reservation ends and the guest is told |
| **3 · Telling the guest** | The app tells the guest, with a notification ([Notifications](../notifications/README.md)). No call: a new booking is stored app only, whatever an older build asks, and the engine closes any guest call it finds owed as skipped, without dialling. How the calls worked: [Calls to guests](../../future/guest-calls.md) | At once | The app shows it |
| **4 · Expiry** | A pending ticket parked for a retry reaches the give-up line; the backstop is any ticket still pending 4 hours after its time | Minute cron | Ends Expired (stored `unresolved`) and the guest is told. A confirmed table never expires |
| **5 · Guest cancels a confirmed table** | The cancel itself is instant. a1 phones the place to release the table. A table the place never confirmed gets no call | One retry 5 minutes later, open or closed; 2 tries. A voicemail earns the second try and counts as delivered on the last; a silent pickup or a phone menu does not | Shows on Needs attention |
| **6 · Place cancels** | The place cancelled on a3's line. The guest gets a notification; nobody calls them | At once | The app shows it |
| **Move a table** | The guest reschedules a confirmed table: a1 asks the place to move it (`modification`) | As step 1 | The old time is released (step 5) |
| **7 · Reminder** | None. The reminder call is part of [Calls to guests](../../future/guest-calls.md) and never rings, whatever `reservations_config.reminder.enabled` says | None | None |

Needs attention is a card on Admin › Logs listing notices, guest calls, reminders and stuck runs that failed. Admin › Configurations › Reservations holds the kill switch **Stop outbound reservation calls**, which holds every outbound call while a3 keeps answering, and a test mode that dials a test line instead of the place ([Reservations](../reservations/README.md)).

## The statuses

A reservation has one status from the ticket catalog ([Tickets](../tickets/README.md)), worked out on every read and never stored: `consumer-reservations-list` and `admin-reservations-list` answer it as `ticket_status`, and the phone and Admin › Places › Reservations show the catalog's word and colour.

- **Pending**: asked for, and no call on the line.
- **Calling**: a pending ticket whose booking call is running (`attempts_state = running`). It starts when the engine claims the ticket, a few seconds before the dial, and ends when the call's result is read. A call ElevenLabs never reports reads Calling until the 30-minute give-up; a run that died before dialling, until the 10-minute reaper.
- **Confirmed**: the place accepted. **Declined**: the place said no. **Cancelled**: the guest or the place cancelled, or the place never answered (stored `unreachable`); the note under it says which.
- **Expired**: the calls ended with no clear answer (stored `unresolved`), or a pending ticket stopped waiting. A pending ticket waits until `pending_until`, the later of its `reserved_at` and, while a counter-offer is open, that offer's deadline (`pendingUntil` in `_shared/reservations/reservation-negotiation.ts`). So a guest who asked for 20:00 and was offered 21:30 reads Pending, sees the offered times and can cancel until 21:00. Both lists answer `pending_until`, and the phone passes it to `reservationTicketStatus` (`packages/place-profile` `lib/ticket-catalog.ts`).
- **Completed**: a confirmed table four hours after its time.

The stored `reservations.status` has six values: `pending`, `confirmed`, `declined`, `cancelled`, `unreachable` (the last call rang out or reached nobody who books; reads Cancelled) and `unresolved` (every other end without a table; reads Expired).
