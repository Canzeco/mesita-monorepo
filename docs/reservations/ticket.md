# The reservation ticket

A reservation is Mesita's most complex ticket: one booking with one status the guest reads, worked by three AI phone agents across up to four calls. This page is the status model (what each status means and how a ticket moves between them) and where a ticket is stored. How every ticket type shares one status catalog and one set of colours: [Tickets](../tickets/README.md).

## Who works it

Three voice agents (`elevenlabs/fleet.json`) on one number, Mesita Line, all introducing themselves as "Mesita":

- **a1**, Outbound to Place, calls the place: book a table, move it, release it or tell the place about a cancel.
- **a2**, Outbound to Guest, calls the guest: the news when the booking asked for a call (every booking made by phone does), the place's counter-offer, an optional reminder.
- **a3**, Inbound from Any, answers calls to Mesita's line: a place from the number Mesita has saved for it (cancel, change, ask about a booking), a guest from their account's verified number (book a table, hear their tables, cancel one), or anyone else (book a table; [Guest calls in](../voice-agent/guest-calls-in.md)).

The agents, their prompts and tools, the retry protocol and the post-call webhook are [Voice agent](../voice-agent/README.md).

## The seven statuses

The server stores `reservations.status` as one of six values: `pending`, `confirmed`, `declined`, `cancelled`, `unreachable`, `unresolved`. The guest never reads those. The app shows ONE status from the shared ticket catalog (`_shared/tickets/catalog.ts`), which `consumer-reservations-list` sends as `ticket_status` and the phone reads in `features/reservations/status.ts`:

| Status | Colour | Final | When |
| --- | --- | --- | --- |
| Pending | Amber | no | Requested, no call on the line. Mesita calls at the next try; the note says when. Also while the guest is choosing among times the place offered. |
| Calling | Blue | no | a1 is on the phone with the place now. It reads Pending again if the call ends without an answer. |
| Confirmed | Green | no | The place said yes and the time is still ahead (or less than four hours past). |
| Completed | Green | yes | Four hours after a confirmed table's time. |
| Declined | Red | yes | The place said no (`declined`). |
| Cancelled | Grey | yes | The guest cancelled (in the app, or on a call from a2), the place called to cancel (`cancelled_by = business`), or the place never answered Mesita's calls (`unreachable`). The note says which. |
| Expired | Grey | yes | Every other end: an unclear call, a wrong number, an outage, offers nobody picked, a failed move (`unresolved`); or a pending table whose time came. |

Two moves come from the clock alone: a pending ticket past its time (or past an open counter-offer's deadline, when that is later) reads Expired, and a confirmed one reads Completed four hours after its time (`PASSED_GRACE_MS`). Neither needs a write. "Needs an answer" is never a status of its own: a counter-offer keeps the ticket Pending and a place's proposed change keeps it Confirmed, and the note under the status asks the guest.

```mermaid
flowchart TB
  RESERVE["Guest taps Reserve"] --> PENDING["PENDING"]
  PENDING -->|"a1 dials the place"| CALLING["CALLING"]
  CALLING -->|"no answer: a later try"| PENDING
  CALLING -->|"place offers other times"| PENDING
  CALLING -->|"place says yes"| CONFIRMED["CONFIRMED"]
  PENDING -->|"guest picks an offered time"| CONFIRMED
  CALLING -->|"place says no"| DECLINED["DECLINED"]
  CALLING -->|"unclear call, wrong number, outage, failed move"| EXPIRED["EXPIRED"]
  PENDING -->|"nobody picks in time, or its time came"| EXPIRED
  CONFIRMED -->|"guest reschedules: the old table holds until the place agrees"| PENDING
  CONFIRMED -->|"place asks a change: accept or keep"| CONFIRMED
  CONFIRMED -->|"4 h after its time"| COMPLETED["COMPLETED"]
  PENDING -->|"guest cancels"| CANCELLED["CANCELLED"]
  CALLING -->|"guest cancels, or the last call goes unanswered"| CANCELLED
  CONFIRMED -->|"guest cancels, or the place calls to cancel"| CANCELLED
```

Beside the status, never a status of its own: a2 may call the guest with the news, an optional reminder call rings about three hours before the table (off unless switched on in the console), and notice calls to the place (a release or a cancel) change nothing the guest sees. Every way through this diagram: [The paths, end to end](paths-end-to-end.md).

## Where a ticket lives

Three tables, all Edge-Function-only (row-level security on, no policy):

- **`reservations`**, the booking: the guest (`consumer_id`), the place (`place_id`), the time (`reserved_at`), the party (`party_size`), the name it is under (`guest_first_name`, `guest_last_name`), `notes`, `status`, the 8-digit `reference_code` (speakable on the phone, `reservation-code.ts`), the numbers dialled (`place_phone`, `consumer_phone`), the guest's choices (`time_window_minutes`, `seating`, and `confirm_notify` and `consumer_notify`, `app` unless an older build asked for a call), the outcome (`reported_verdict`, `reported_time`, `confirmed_terms`, `alternatives`, `outcome_note`, `end_reason` (why it ended with no table), `cancelled_by`, `modification_of` for a move), the run token (`run_id`, `claimed_at`) and `is_test`.
- **`reservation_calls`**, always four rows per reservation, one per kind, made with it: `attempt` (the booking call to the place), `callback` (the call to the guest), `notice` (to the place; `subkind` `place_cancel` · `guest_cancel` · `change_declined` · `offer_taken`) and `reminder`. Each row has its own `status`, `attempts`, `next_at` (when it is due), `conversation_id`, a `log` with one entry per call placed (newest 30 kept, `LOG_CAP`) and a `note` (what happened last). The log rules are `_shared/reservations/call-log.ts`; the full call log is shown on Admin › Places › Reservations ([Admin and testing](admin-and-testing.md)).
- **`reservation_changes`**, a place's proposed changes to a confirmed table: new time and/or party, a note, and `status` `proposed` · `accepted` · `declined` · `expired` · `replaced`.

**One door.** Every write goes through `_shared/reservations/reservation-doc.ts`, which hands the SQL function `reservation_write` one write across the three tables with its guards (the run token, the call's state, the call id), checked under the reservation's row lock. A late or repeated report therefore changes nothing. A new booking is the one exception: `reservation_insert_capped` inserts it with its booking call due now, inside the cap's lock. The functions still speak one flat reservation (`state`, `attempts_state`, `change_state`…); `reservation-split.ts` maps that onto the three tables, so the apps' JSON keeps the flat shape. Beside the door sit the parts it uses: `reservation-shape.ts` holds the flat row's type, its closed values, the patch keys and the shared constants (`owedNotice`, `PASSED_GRACE_MS`); `reservation-validate.ts` holds `validateReservationPatch`, which checks every patch before it reaches Postgres; `reservation-legs-read.ts` reads the two call and change tables (`withLegs`, `callsOfKind`, `failedCalls`). Every read and write of `reservations` itself stays in the door.
