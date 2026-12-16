# Always moves

The one promise of reservations: **no ticket is left hanging and nobody cancels silently.** Every reservation ends Confirmed (then Completed), Declined, Cancelled or Expired, and the guest is told. This page is the set of rules that keep that promise when things go wrong: dead ends, late or lost call reports, our own outages, stuck work and cost runaways. The calls themselves (retries, the post-call webhook) are [Voice agent](../voice-agent/README.md).

## Every dead end ends the ticket and tells the guest

`_shared/reservations/reservation-dead-end.ts` gives every dead end one patch, so "ended" means the same everywhere: a final state, nothing left scheduled for the place.

| Ends at once | Retries first, ends when the tries run out |
| --- | --- |
| no number to dial; in test mode, no guest phone and no test number | a call that rang out |
| Reservations switched off for the place | a call the phone provider refused to place |
| the calling key is missing | a call answered by nobody who books (a machine, a menu, a silent line, a hold nobody came back from) |
| the run crashed | a call Mesita could not read (no verdict) |
| a wrong number | our line or ElevenLabs down (the outage clock below) |
| the table's time reached while still booking | |
| the guest never picked one of the place's offered times | |

The stored state is `unreachable` when the last call rang out or reached nobody who books, and `unresolved` for the rest; the first reads **Cancelled**, because the place did not answer, and the second **Expired**. Each end also stores why (`end_reason`, the closed list `END_REASONS` in `reservation-shape.ts`), and the guest reads that reason, never a guess: no call is ever claimed that was not made ([The guest's side](guest-side.md)). Each end writes one Me › Notifications row and its push, only when the end actually landed (a ticket the guest moved or cancelled meanwhile is not notified about). A booking whose older build asked for a call (`consumer_notify = call`) is also owed a2's `not_booked` call on every end without a table (declined, unreachable, unresolved), except a missing calling key; a2 rings only inside the guest's daytime hours and never at or after the table's time.

## The give-up line

After its first two calls, a ticket still unconfirmed a set time before the table ends and the guest is told. The lead is a live tunable on Admin › Configurations › Reservations › Retries (`retry.expireBeforeMinutes`). No try is parked past it, whatever parked it (a no-answer, the place's daily call cap, the outage clock, a platform kill): a try that would land past the line ends the ticket at once, with the cause in the note: `unreachable` when the call before it went unanswered, `unresolved` otherwise. A held call is not charged. As a backstop, the minute cron ends any pending ticket four hours past its time.

## Old calls can't overwrite new ones

Each claim, reschedule and cancel changes the reservation's run token (`run_id`). A call's result is accepted only for the current token, call kind and conversation id, checked under the reservation's row lock (`reservation_write`, [The reservation ticket](ticket.md)). A late report from an older call is ignored; a second delivery of the same result adds nothing.

## Our outage is not the place's fault

An ElevenLabs quota stop or server error, or our calling line failing, waits on its own clock: 15 minutes, doubling to a 4-hour ceiling, at most 8 times (`outageRetryAt` in `_shared/reservations/reservation-run.ts`). It never uses up one of the place's tries. The ticket ends when that clock is spent, or when the table's time would pass before the next wait is over. Every new notice to the place starts with a fresh outage clock (a cancel or release, a kept table, a picked offer); what the booking call spent is not the notice's.

## A change always reaches the place

A reschedule from the app and a new time asked by phone are queued like a new booking: due now, so the minute cron places the call even if the immediate start is lost. A confirmed table being moved carries its old slot (`modification_of`), so a1 asks the place to move it and a failed move releases the old table. If the guest cancels or reschedules while a1 is on the phone and the place says yes or offers times, a1's report comes back `release_now`, and a1 tells the place on that same call not to hold anything.

## Stuck work heals

The minute cron (`cron-reservations-retry`) first asks whether anything is live at all and stops there when nothing is. Otherwise it buries dead work before waking live work, so a recovery after an outage never phones about a table that already passed:

1. Offers nobody picked by their deadline end the ticket and owe the place a release.
2. A place's proposed change nobody answered expires: the original table stands and a1 tells the place.
3. Pending tickets four hours past their time end Expired; owed notices about a table four hours gone are skipped.
4. A claim older than 10 minutes whose call was never placed goes back to the queue (`STALE_CLAIM_MS`), as does an unplaced call with no claim time.
5. A call that was placed is never re-dialled: the cron reads its conversation once per sweep and applies the result through the same door as the webhook. Still not final after 30 minutes (`GIVE_UP_AFTER_MS`), it counts as one used, unread try.
6. Finished calls release their claims (`reservation_release_idle_claims`, one statement, oldest first), then the due calls are woken, soonest first.

## Cost guards

Each guard is a live tunable in `reservations_config.limits`; only the kill switch has a control in the console (the Calls card):

- **Reschedules per reservation per day.** The count joins the move's compare-and-swap, so two reschedules at once cannot both pass; the loser gets 429.
- **Calls per place per day**, counted in the place's own day; booking calls and place notices share it. A booking call over it is not placed and uses no try: it waits six hours, or until 30 minutes after the next opening when the place is closed by then.
- **The kill switch** (**Stop outbound reservation calls**) holds every outbound call 30 minutes at a time and parks nothing that is already finished or running. A new booking held this way has rung no try, so it reads Pending until its time, then Expired. Turning the switch off sends every waiting call within a minute. Inbound calls still reach a3.

The guest-side limits (the monthly cap and the daily create limit) are [The monthly cap and cancels](reservation-cap.md).
