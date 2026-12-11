# The Reserve page

The Reserve page is where a guest asks for a table. It is a full page on the phone, `/reserve/<placeId>` (`apps/mobile/src/features/reservations/screens/reserve-screen.tsx`), with one step per screen: **When**, **People**, **Details**, and a fourth, **Test**, only while calls are in test mode. Sending it creates a pending reservation and Mesita's agent rings the place at once. The server re-checks every rule the page shows, because a stale screen or a direct call never sees the page.

## The header

One unboxed row: Back (the previous step, or leave the page from the first), the place's small round photo and name, and on the right the **reservations-left pill**. Under it, thin red step segments with "When · 1 of 3". The pill reads "2 of 3 left" in grey; at none left it turns red, "None left", and a tap opens the Mesita One step when that would help, otherwise it says the reset day ("None left · Dec 1"). The pill is not drawn while the plan loads, when its read fails, or when the cap does not apply.

A pinned red button at the foot carries the summary ("Next · Thu 19 20:00 · 2 people", then on the last step "Reserve · Thu 19 20:00 · 2 people"). Closing a page the guest has not touched asks nothing; closing after a change asks before discarding it.

## The steps

- **When.** *Date* is a month calendar, Monday to Sunday, of every bookable day; today wears a dot and a day with no times is dead. *Time* is one grid of every time still ahead on the place's clock, four chips a row. *How flexible?* sits under it: **Exact · ± 30 min · ± 1 hour** (default ± 30 min), with the range it means under it (20:00 at ± 30 min is 19:30–20:30).
- **People.** The party size, 1 to 10, and an optional note with no length limit.
- **Details.** First and last name, prefilled from the profile and editable. **Call me back at**: the profile's phone, editable for this request only. With no phone the page says answers come in the app, and the request goes out with app news only. With a phone, **How should we tell you?** follows, once for *Reservation confirmed* and once for *Reservation not possible*, each **App** or **App + call**.
- **Test**, only while the console points calls away from the place (`test_call` from `consumer-plan-get`; a failed read leaves the step out) and only on a new booking: a yellow warning that Mesita will call the guest's own number instead of the place, and the guest should answer as the waiter.

"Our AI agent will call this place to request the table." sits once, above the button that sends the request. It is not shown on Test, on Your table, on the Mesita One step, or when the month is full.

**Your table.** When the guest already holds a live table at this place, that is the only step: "You already have a table here · One table per place. Change it, or cancel it to book another.", a red **Change it** (the table's Reschedule page) and an outlined **Cancel it** (the table's page, where the cancel happens). Above any step, "Your reservations here" lists the guest's upcoming tables at this place with their status. While the guest's tables are still being read, Next and Reserve wait with "Checking your reservations…", so a live table is never missed.

**The Reserve red** is the brand's `reserve` colour, #DA3743 with white text (`assets/brand/brand.json`, the phone's `colors.reserve`). It marks every selected choice, the step segments, the pill at none left and the Reserve button; never errors, never fake urgency.

## Days and hours

- **Days:** at most one calendar month ahead, on the place's clock (`HORIZON_MONTHS` in the phone's `features/reservations/slots.ts`, `BOOKING_HORIZON_MONTHS` in `_shared/reservations/reservation-bounds.ts`). The server refuses a later time with 400 "Pick a time within the next month", and a past one with "Pick a time in the future."
- **Hours:** when Mesita holds the place's opening hours, the grid lists only times inside them, the last one hour before closing (`LAST_TABLE_MINUTES`), and a closed day is dead. A shift past midnight carries into the next day. A place with no hours offers 18:00–23:00 every half hour.
- **No reservations 00:00–06:00, anywhere.** The place's hours still show, but neither the page nor the server books a time between midnight and 6:00 on the place's clock, even at a place with no hours. One rule decides it everywhere: `inNightBan` in `_shared/reservations/reservation-hours.ts` (`NO_RESERVATIONS_BEFORE_MINUTE`), mirrored in the phone's `slots.ts`. The server refuses a time outside the hours or inside the ban with 409 `place_closed` (`slotInHours`) on `consumer-reservation-create` and `consumer-reservation-update`; a change that keeps its time is not judged again. The same ban covers a new time the guest asks a2 for by phone («Mesita no reserva entre las 12 de la noche y las 6 de la mañana»), and the place's own counter-offers: a time a1 hears in the ban or already past is never stored (`offerIsBookable`), and a pick of one is refused with 409 `place_closed`.
- **The call does not wait for opening time.** The first try rings at once, open or closed; later tries follow the place's hours ([Voice agent](../voice-agent/README.md)).

## What a request carries

`consumer-reservation-create`, with the rules in `_shared/reservations/reservation-book.ts`:

- `reserved_at`, picked on the place's wall clock in its time zone, and `party_size`, 1 to 10 (the database checks it too);
- `notes`;
- the name the table is under, `guest_first_name` and `guest_last_name`, both required (400 `name_required`); the place books the table under it and the agents find the booking by it;
- the callback phone, stored as `consumer_phone`; a typed number must be whole, with its country code (400 `bad_phone`);
- How flexible?, stored as `time_window_minutes` 0 | 30 | 60;
- How should we tell you?, stored as `confirm_notify` (Reservation confirmed) and `consumer_notify` (Reservation not possible), each `app` or `call`; both are `app` when there is no phone;
- `request_id`, one per request.

`seating` (`any` · `inside` · `outside` · `bar`) exists on the ticket but the page does not ask it, so tickets carry `any`. The name, phone, window and notify choices are set on a new request only, never on a change.

**The gates, in order.** A repeated `request_id` returns the reservation it already made (`replayed: true`), before any other gate. A live reservation at the same place, at any time, answers 409 `already_reserved`: one live table per place. Then the place must exist (404 `place_not_found`), have a finished profile (409 `profile_not_ready`), take reservations (409 `reservations_off`, [The place's side](place-side.md)), and be open at that time (409 `place_closed`); the time must be inside the horizon; the name must be whole; and the guest must be inside the monthly cap and the daily create limit ([The monthly cap and cancels](reservation-cap.md)). Mesita's own test guest (the account store reviewers use) may book only at a place marked as a test place (`refuseOutsideTestPlace`).

## The cap inside the page

The page reads the guest's plan once (`consumer-plan-get`, rules in `features/reservations/reserve-plan.ts`) and shows the count in the pill. The cap applies only when the guest has no live table here (a change never counts). Every check fails open; the server enforces the cap at submit anyway.

When none are left and Mesita One would help (a Free guest with no personal cap), the last button reads **Get more reservations** and opens the Mesita One step: the Mesita One card with its price and **Upgrade**, which opens Stripe Checkout in an auth sheet (`startPlan` in `features/reservations/plan.ts`, `consumer-plan-start`). The page stays mounted under the sheet, so the half-made booking is still there when Checkout returns with `?plan=cs_…`, read as paid, pending, failed or check failed (Try again). Otherwise the last step reads "You've used your N reservations this month. More on [day]." over a disabled "No reservations left this month".

A refusal at submit is read the same way: `reservation_limit_reached` reads the plan again and opens the Mesita One step when it helps, otherwise shows the error with "See your plan" (Me › Plan). The daily limit is said as today's, with no Mesita One offer. The funnel events are `reserve_you_view`, `reserve_pro_shown` and `reserve_upgrade_tap`.

## The done screen

"Reservation requested", one card of rows (Place with its photo, When, People), then a red dot and one line: "Mesita is calling [place] now". In test mode it reads "Mesita calls your number, not [place]. Answer as the waiter."; and when the re-read shows the try parked for later, that note instead ("Mesita calls at …"). Under it, "We'll update this reservation once the place answers." with the reservations left this month, then a red **View reservation** (the table's page, replacing the wizard so Back never returns to the form) over an outlined **Done**.

**Prepay now.** When the place sells vouchers with a bonus that are not sold out, a card says "Prepay now, your +N% bonus is ready before you arrive." over an outlined **Offers** button (the place's Offers page). N is the place's best voucher bonus, read exactly as the place screen's Offers tile reads it (`usePlaceMoney`, `mergeMoney`, `rowOfferSlides`). When the table is sooner than that voucher's bonus wait, it reads "Prepay now: pay with credit tonight, your +N% bonus is ready for your next visit." A place that sells nothing with a bonus shows no card. Code: `features/reservations/prepay-nudge.ts`. Vouchers themselves: [Vouchers](../vouchers/README.md).
