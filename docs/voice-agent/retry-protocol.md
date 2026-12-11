# The retry protocol

When a1's booking call is not answered, Mesita calls again, but not all night: two quick tries, then tries paced by the place's opening hours, until the calls run out or the table is too close. `nextAttemptAt` in `_shared/reservations/reservation-retry.ts` is the one scheduler of the booking call ([A reservation's calls](reservation-calls.md), step 1); the minute cron `cron-reservations-retry` wakes each parked try.

## When tries ring

- **Try 1** rings at once, and **try 2** five minutes later, whether the place is open or closed.
- **Try 3** rings 30 minutes after the place next opens (30 minutes from now when it is open).
- **Try 4 and later** ring every 30 minutes while it is open; a try that would land after closing waits until 30 minutes after the next opening.

A place that did not pick up twice in five minutes is probably closed, and ringing it every half hour overnight books nothing. A place with no usable hours counts as open: Mesita would rather try than park a table on missing data. Hours come from `places.hours`, in the place's own time zone.

## What uses a try

A call that rang out or that a machine picked up, one the provider refused to place (a refusal that is not Mesita's own outage), one Mesita could not read, and one answered by nobody who books. An outage on Mesita's side or ElevenLabs' runs on its own clock and does not burn tries ([Reservations](../reservations/README.md)).

## The two numbers

Two numbers are configuration, on the Retries card of Admin › Configurations › Reservations (`reservations_config.retry`): **Calls per reservation** (`maxAttempts`), stamped on the ticket as `attempts_planned` at every wake, and **Give up · minutes before the table** (`expireBeforeMinutes`). A missing config, or a stored number outside its range, reads as the seed (`RETRY_SEED`); the card holds Save while a number is out of range and the save gate (`normalizeConfig`) refuses one too.

When the minute sweep cannot read the config it does nothing for that minute: no ticket is ended or woken by the seeds, and the next minute reads again. Only the sweep stops; when a call's result is applied and that read fails, the give-up minutes are the seed.

## How it stops

The protocol stops in four ways, and each ends the reservation as Expired and tells the guest:

1. **The calls are spent.** The ticket ends with the last call, whether it rang out, was unread or was answered with no verdict; the booking leg is `exhausted` with nothing due.
2. **The give-up line.** The minute sweep (`retry-sweep.ts`, step 1) ends a pending ticket parked for a retry once its table is closer than the give-up minutes. It skips a ticket whose call is on the line and one waiting on the guest's pick.
3. **No try can ring in time.** When a call ends and the next try (try 3 or later) would ring on or after the give-up line, the ticket ends with that call, so the guest does not read Pending until the line. The sweep also ends at once a ticket already parked on such a try (its reply counts them as `expired_out_of_time`). Example, with a two-hour give-up: booked at 23:00 for 14:00 tomorrow at a place that opens at 13:00, tries ring at 23:00 and 23:05, try 3 would be 13:30, the line is 12:00, so the ticket ends at 23:05.
4. **The table's time.** Nothing rings at or after it, and four hours after it the sweep ends any ticket still pending.

Try 2 is bound only by the table's time, so a table asked for inside the give-up minutes still gets both quick tries. The end note counts the calls made, not the maximum (for example `no answer after 2 intents — the next try would ring less than 120 min before the table's time`). A ticket that was moving a held table (`modification_of`) also owes the place its release notice, whatever its last call was.

Cancel and release notices to a place are not on this protocol: they get one retry five minutes later, open or closed. Guest calls have their own short ladder (step 3).
