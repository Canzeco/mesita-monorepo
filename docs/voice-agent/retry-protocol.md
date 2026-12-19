# The retry protocol

When nobody answers a1's booking call, Mesita calls again, a few times and at hours when someone can pick up, then stops and tells the guest. The rule is short: an open place gets two calls, a closed one gets three. `_shared/reservations/reservation-retry.ts` holds it all, with `nextAttemptAt` the one scheduler of the booking call ([A reservation's calls](reservation-calls.md), step 1); the minute cron `cron-reservations-retry` wakes each call that waits.

## When calls ring

| Booked while the place is open | Booked while it is closed |
| --- | --- |
| **Call 1**: now | **Call 1**: now |
| **Call 2**: 15 minutes later | **Call 2**: 30 minutes after it opens |
| It ends | **Call 3**: 15 minutes later |
| | It ends |

If nobody answered any of them, the reservation ends and the guest reads **Cancelled**, with the reason: the place did not answer.

## The edges

- **Only the first call may ring a closed place.** If the place is closed when a later call is due, that call waits until 30 minutes after it next opens. So a place called at 21:50 that closes at 22:00 gets its second call the next day, 30 minutes after opening.
- **The first call decides how many there are.** A place that was open then gets two, even if it closes before the second. One that was closed gets three, even if it opens right after. The number is stamped on the ticket as `attempts_planned` at every wake (`callsAllowed`, from the round's first call in the log).
- **A place with no usable hours counts as open**: Mesita would rather try than park a table on missing data. Hours come from `places.hours`, in the place's own time zone.
- **A new request starts over.** When the guest asks for another time or moves the table, the count starts again with that round's first call.
- **An outage uses no call.** When Mesita or ElevenLabs is down, the call waits on its own clock and is not counted.

## What counts as no answer

A call that rang out; one that only a machine took (an answering machine, a phone menu, hold music, a line where nobody speaks); one where a person said "please hold" and nobody came back, or where nobody who books could be reached; one the provider refused to place; and one whose result Mesita could not read ([How a call ends](how-a-call-ends.md)).

## The numbers

They are on Admin › Settings › Reservations › Tries, all but Minutes after opening, which has no box since MESITA-7452, and stored in `reservations_config.retry`. A change is read at the next wake, so it also reaches reservations already waiting.

| Field | Key | Default | Range |
| --- | --- | --- | --- |
| Calls per reservation | `maxAttempts` | 3 | 1–10 |
| Minutes between calls | `betweenMinutes` | 15 | 5–240 |
| Minutes after opening | `afterOpeningMinutes` | 30 | 0–240 |
| Give up, minutes before the table | `expireBeforeMinutes` | 120 | 0–1440 |
| Longest call | `maxCallMinutes` | 5 | 2–15 |

Calls per reservation is the count for a place that was closed at the first call; an open one gets one fewer, and never less than one. A missing number, or a stored one outside its range, reads as the default (`RETRY_SEED`, `RETRY_BOUNDS`). The page holds Save while a number is out of range, and the save gate (`normalizeConfig`) refuses it too.

When the minute sweep cannot read the config it does nothing for that minute: no ticket is ended or woken by the defaults. When a call's result is applied and that read fails, the defaults stand in.

## How it stops

1. **The calls are spent.** Nobody answered the last one: stored `unreachable`, read Cancelled. If the last call was answered but gave no clear result, it is stored `unresolved` and reads Expired, because Mesita cannot say that nobody answered.
2. **The table is too close.** Nothing rings at or after the table's time. From the third call on, nothing rings inside the give-up minutes either. A call that could not ring in time is never parked: the ticket ends with the call before it, so the guest is not left reading Pending. Example, with two hours to give up: booked at 23:00 for 15:00 tomorrow at a place that opens at 13:00. Calls ring at 23:00 and 13:30; call 3 would be 13:45, past the 13:00 line, so the reservation ends at 13:30.
3. **The sweep.** It ends a ticket that reached the line while it waited, for example when an admin raised the number, and four hours after the table's time any ticket still pending. Both read Expired.

The first two calls are bound only by the table's time, so a table asked for at 19:00 for 20:00 still gets both. The end note counts the calls made. A ticket that was moving a held table also owes the place its release notice, whatever its last call was.

Cancel and release notices to a place are not on this protocol: they get one retry five minutes later, open or closed. Mesita calls no guest: the app tells them ([A reservation's calls](reservation-calls.md), step 3).
