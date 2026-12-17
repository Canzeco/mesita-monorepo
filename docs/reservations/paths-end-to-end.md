# The paths, end to end

Every way a reservation ends, from the guest's tap to the last notice. "The guest reads" below is the ticket's status ([The reservation ticket](ticket.md)); a "row" is the Me › Notifications row, each pushed under its switch ([Notifications](../notifications/README.md)). Every write goes through the one door and nudges the guest's open screens ([The guest's side](guest-side.md)). How a1, a2 and a3 conduct the calls: [Voice agent](../voice-agent/README.md).

## The start, on every path

The tap (`consumer-reservation-create`) inserts the ticket through `reservation_insert_capped` with its booking call due now, nudges the place's live channel, and writes the `made` row ("is being asked for your table", switch `reservation_made`). Then it hands the ticket to the call engine (`internal-reservation-call-place`); if that hand-off is lost, the minute cron starts it anyway. The guest reads: **Pending**, then **Calling** from the moment the engine claims the call, a few seconds before the dial.

## The place answers

Every guest is told in the app only: Mesita calls no guest ([Calls to guests](../../future/guest-calls.md)), whatever an older phone build asks.

- **Confirmed on the first call.** a1 reports `confirmed`, with the new time when it took another one inside the guest's window. The result arrives by the post-call webhook or the minute sweep. The ticket stores `confirmed` (and the new `reserved_at`). Row `confirmed`. The guest reads: Calling → Confirmed → Completed four hours after the table.
- **Refused.** a1 reports `declined`. Row `declined`. During a move, a1 already asked the place to drop the old table on that call. Ends **Declined**.
- **A counter-offer the guest takes.** a1 reports other times (up to five; a time in 00:00–06:00 or already past is dropped before it is stored). The ticket stays Pending. Row `counter_offer` (switch `reservation_needs_answer`). The pick, in the app (`consumer-reservation-confirm`), confirms on the spot with no row and no push, since it is the guest's own act. A second tap answers 409 `already_confirmed`, which the phone shows as done; a pick after the offers were released answers 409 `offers_gone`. The pick owes the place an `offer_taken` notice so it knows which time to keep (one retry five minutes later; a voicemail on the last try counts as delivered). If the place says on that call that the time is gone, the ticket ends `unresolved` with row and push. Asking for yet another time starts a new round, queued like a new booking, at most two rounds (`MAX_NEGOTIATION_ROUNDS`). Ends **Confirmed**.
- **A counter-offer the guest lets lapse.** Each offer waits until 30 minutes before the latest time the place offered, never more than a month past the asked time (`offerDeadline` in `_shared/reservations/reservation-negotiation.ts`). Then the sweep ends the ticket `unresolved` and owes the place an `offer_release` notice so it frees the times it held. Row `unresolved`. Ends **Expired**.

## The place does not answer

- **Nobody answers.** Each call that rings out, is refused by the provider, is picked up by a machine or a silent line, or is left on hold uses a try and parks the next one by the retry protocol: 15 minutes later at an open place, 30 minutes after it opens at a closed one, two calls in all when it was open and three when it was closed ([The retry protocol](../voice-agent/retry-protocol.md)). The guest reads Pending between calls and Calling during each. When the last call goes unanswered, or the next one could not ring in time, the ticket ends `unreachable` (row `unreachable`) and the note says the place did not answer. Ends **Cancelled**. Only a ticket the minute sweep ends at the give-up line is `unresolved` (row `unresolved`) and reads Expired.
- **A voicemail.** A call a1 reports as a machine, or one where the transcript has no turn from the other side, is no answer: one used try, and the next call opens plainly. A voicemail whose greeting the transcript holds as a real turn counts as answered with no verdict (next bullet). Ends **Cancelled** if nothing better follows.
- **A call with no readable result.** Not final after 30 minutes, placed without a conversation id, or answered with no verdict: one used try, and the next call first asks whether the table is already noted. When the tries are spent it ends `unresolved`. Ends **Expired**.
- **A wrong number.** a1 reports the line is not the place: the ticket ends `unresolved` at once, row `unresolved`. Ends **Expired**.
- **A place with no opening hours.** The Reserve page offers 18:00–23:00 and the retry protocol treats the place as always open.
- **A booking made while the place is closed.** The first call rings at once. If nobody answers, the second waits until 30 minutes after the place opens and the third rings 15 minutes after that.

## The guest changes their mind

- **A move.** The guest's reschedule (`consumer-reservation-update`; it counts as one of the month's reservations) of a pending ticket starts a new round of calls. Of a confirmed ticket, it goes back to Pending carrying the old slot (`modification_of`), and a1 asks the place to move the table; the old table holds until the place agrees. The guest reads: Pending → Calling → Confirmed at the new time. A move that fails ends Cancelled when the place never answered and Expired otherwise, and owes the place a release of the old table. That release is never dialled to a number that just proved wrong, unless the place's number changed since (`wrongLineStop` in `_shared/reservations/call-launch-gates.ts`); it shows on Needs attention instead.
- **A cancel by the guest.** Instant: stored `cancelled`, no row, no push. The app and a2 share one cancel (`cancelAsGuest`): the gate of [When a cancel lands](reservation-cap.md), then a compare-and-swap that lands only while the ticket is pending or confirmed; one that loses re-reads and answers `already: true` or 409 `final`. If the place holds something (a confirmed table, a yes or offer a1 just heard, a pending move, an open counter-offer), the cancel owes it a `place_cancel` notice: one retry five minutes later, a failure listed on Needs attention. A pending ticket the place never agreed to owes nothing. Two cancels at once ring the place once. If another notice is dialing when the cancel lands, its result is turned into the cancel notice instead, so the place always hears the last word; a picked offer the place never heard about becomes a release of every offered time. Ends **Cancelled**.

## The place changes its mind

- **The place cancels.** The place phones Mesita's line from the number Mesita has saved for it; a3 finds the table, reads it back, and on a yes cancels it (`cancelForPlaceLine` in `_shared/reservations/place-lane.ts`, under the same gate, so a declined, expired or past table is refused with no write). Stored `cancelled` by the business, row `place_cancelled` with its push. No call follows. Ends **Cancelled**.
- **The place asks a change.** a3 proposes a new time or party for a confirmed table (`agent-place-reservation-change`, `_shared/reservations/reservation-change.ts`); the proposed time must be at least 30 minutes ahead and pass the same hour rules. The table keeps its current time and a `reservation_changes` row waits for the guest, with row `change_proposed` (switch `reservation_needs_answer`). The guest answers in the app until two hours before the earlier of the two times, at most 24 hours; with under 15 minutes left the place hears it is too late. **Accept** moves the table on the spot (the place already offered it, so no call). **Decline**, or no answer, keeps the original table and a1 tells the place (`change_declined`). Ends **Confirmed**, moved or kept.

## Notices to the place

Every place notice (cancel, release, offer taken, change declined) rings open or closed, counts against the place's daily call cap (past it, it waits six hours), checks first that the place is still listed, and gets one retry five minutes later. A voicemail on the last try counts as delivered; a silent pickup or a phone menu does not. One never delivered is listed on Admin › Logs › Needs attention under a headline that says who was never told. A notice about a table four hours gone is skipped.

## When the post-call report is late, twice or never

- **Never:** the minute sweep reads the placed call itself from its first sweep and applies the result (the place notes for that call are not written).
- **Twice:** the second delivery finds the call no longer waiting for that conversation and changes nothing.
- **Late:** after the sweep's 30-minute give-up the call already counted as one unread try, and the late result is ignored. A verdict a1 reported during the call, through its tool, was stored on the ticket at once and decides even when the post-call result is never read.
