# The retry protocol

`nextAttemptAt` in `_shared/reservations/reservation-retry.ts` is the one scheduler of the booking call ([A reservation's calls](reservation-calls.md), step 1).

**When tries ring.** Try 1 rings at once and try 2 five minutes later, both whether the place is open or closed. Try 3 rings 30 minutes after the place next opens (30 minutes from now when it is open), and later tries every 30 minutes while it is open; a try that would land after closing waits until 30 minutes after the next opening. A place with no usable hours counts as open.

**What uses a try.** A call that rang out or that a machine picked up, one the provider refused to place (a refusal that is not our outage), one Mesita could not read, and one answered by nobody who books.

**The two numbers** are configuration, on the Retries card of Admin › Configurations › Reservations (`reservations_config.retry`; a row with no config, or a stored number outside its range, reads as the seed, `RETRY_SEED`): Calls per reservation (`maxAttempts`, 1 to 20), stamped on the ticket as `attempts_planned` at every wake, and Give up · minutes before the table (`expireBeforeMinutes`, 0 to 1440). The card holds Save while a number is outside its range, the save gate (`normalizeConfig`) refuses one too, and the page's FAQ states the Give up number as saved, in hours and minutes. When the minute sweep cannot read the config it stops for that minute and does nothing: no ticket is ended or woken by the seeds, and the next minute reads again. Only the sweep stops: when a call's result is applied and that read fails, the give-up minutes are the seed.

## How it stops

The protocol stops in four ways, and each ends the reservation as Expired and tells the guest:

1. **The calls are spent.** The ticket ends with the last call; the booking call is `exhausted` with nothing due, whether that call rang out, was unread or was answered with no verdict.
2. **The give-up line.** The minute sweep (`retry-sweep.ts`, step 1) ends a pending ticket parked for a retry once its table is closer than the give-up minutes. It skips a ticket whose call is on the line and one waiting on the guest's pick.
3. **No try can ring in time.** When a call ends and the next try (try 3 or later) would ring on or after that line, the ticket ends with that call, so the guest does not read Pending until the line. The sweep also ends, at once, a ticket already parked on such a try (its reply counts them as `expired_out_of_time`). With a give-up of 120 minutes: booked at 23:00 for 14:00 tomorrow at a place that opens at 13:00, tries ring at 23:00 and 23:05, try 3 would be 13:30, the line is 12:00, so the ticket ends at 23:05.
4. **The table's time.** Nothing rings at or after it, and four hours after it the sweep ends any ticket still pending.

Try 2 is bound only by the table's time, so a table asked for inside the give-up minutes still gets both immediate tries. The end note counts the calls made, not the maximum (`no answer after 2 intents — the next try would ring less than 120 min before the table's time`). A ticket that was moving a held table (`modification_of`) also owes the place its release notice, whatever its last call was, an unread one included. Cancel and release notices to a place are not on this protocol: one retry five minutes later, open or closed.
