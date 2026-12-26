# The monthly cap and cancels

Every reservation is a real, metered phone call to a place, so a guest gets a fixed number of reservations a month. It is the only limit on a guest's reservations (Pato, MESITA-7258): none per day, none per reservation. This page covers it, Mesita One (the guest's paid plan, off at launch), and when a cancel or a move is still allowed.

## The monthly cap

**10 reservation requests a month for every guest, and every request counts**, whatever it became: cancelled, declined and unanswered ones too. **A change counts as one more**, whatever it changes, since it rings the place again. Only test reservations stay out. The month is Mexico City's calendar month, whatever the place's zone.

**The number is set on Admin › Settings › Reservations**, as "Reservation requests per guest" (`reservations_per_guest_month` in `app_limits`; [Limits](../admins/limits.md)). `monthlyReservationCap` in `_shared/reservations/reservation-cap.ts` reads it for every booking and change, so a saved number holds from the next one. Switched off, nothing caps the month. A booking that cannot read it is refused with a 500, since each one is a paid call.

The count, the one-live-table-per-place check and the insert are one locked database call, `reservation_insert_capped`, so two screens cannot both pass the cap. A change takes its place with `reservation_move_take` under the same lock: one `app_limit_takes` row, deleted again when the change is not written (`takeMove`, `giveBackMove`). Both count with `reservation_month_used`, which is also the number the guest reads. Over it: 409 `reservation_limit_reached` with the `limit`, and one hit on the Limits page.

**What the guest sees.** `consumer-plan-get` answers `cap` and `used` for the month. Me › Reservations › Limits is one big number, how many are left, and one line: how many a month, that a change counts, and the day more come. Reserve's first step shows a bar (`month-bar.tsx`), "7 of 10 reservations left this month" ([The Reserve page](reserve-page.md)); with none left it says "You've used your 10 reservations this month." and the day more come. On Reserve the bar is absent when the read fails or the limit is off (`cap_lifted: true`); Limits then offers a retry, or says there is no limit right now.

- **Mesita One** is the guest's paid plan, **off at launch**: US$1 a month by Stripe subscription (`PRO_PRICE_CENTS` in `_shared/consumers/guest-plan.ts`; stored as `consumers.plan = 'premium'`). While `MESITA_ONE_ON` is false (`apps/mobile/shared/src/features/reservations/reserve-plan.ts`), Me has no Plan cell, nothing offers the upgrade, and `/me/plan` shows only the Premier a guest pays for places. The server side stays: `consumer-plan-start` opens Stripe Checkout, `consumer-plan-cancel` ends it, a Mesita One whose paid month ran out counts as Free, and the cap is the same number for both plans. To sell it again, turn `MESITA_ONE_ON` on and give Mesita One a limit of its own beside the guest's. Its "Soon" perks (better prepay rates, an MCP connector) are not built: no connector, server or link table exists. The guest's account and plan as a whole: [Consumers](../consumers/README.md).
- **A guest's own cap.** `consumers.reservation_cap_override` (0 to 1000, null = the number on Admin › Settings › Reservations) replaces it for that guest when set. No app or admin screen writes it, and the guest's own profile update refuses it.
- **Test reservations.** A reservation made while the console's test mode is on is stored `is_test = true` (`bookedInTestMode` in `_shared/reservations/reservation-create.ts`; a missing or malformed setting reads as on). It stays out of the cap, the calendar feed and the plan's counts, but it is still the guest's own table: listed in Tickets and answered like any other.

## When a cancel lands

A cancel lands only on a live table (pending or confirmed) whose time has not passed. The same gate runs at every door: the app, and a3 on the place's own call (`cancelGate` in `_shared/reservations/reservation-cancel.ts`):

| The ticket | Answer |
| --- | --- |
| already cancelled | `ok: true, already: true` |
| declined, unreachable or unresolved | 409 `final` |
| time already passed | 409 `passed` (a place's "cancel" of a past table is a no-show, which is [not built](not-built.md)) |

A pending ticket with an open counter-offer stays cancellable until the offer's deadline (`guestCancelUntilOf` in `_shared/reservations/reservation-guest-cancel.ts`), the same instant the list turns it Expired, so the button and the voice doors close together.

A refused cancel's 409 also carries `say`, the Spanish line an agent speaks (`REFUSED_SAY`): the agents never read the error text aloud and never say the table was cancelled. Any other refusal (403 for a caller whose number does not match the place, 404 for an unknown code, 500 for an error) carries no `say`; a3's `place_cancel_refused` step then speaks its own neutral line (`CANCEL_REFUSED_PLACE` in `_shared/reservations/reservationist/closing.ts`), never implying the table was cancelled.

How the cancel is written and when the place is told: [The paths, end to end](paths-end-to-end.md).

## When a move lands

A reschedule (`consumer-reservation-update`) is allowed only on a pending or confirmed ticket whose time has not passed. The new time passes the same checks as a new booking: the place takes reservations, the time is inside its hours and outside 00:00–06:00, within a month. It counts as one of the month's reservations; past the cap it is refused with 409 `reservation_limit_reached`, and "Move your table" says the month's limit is reached.
