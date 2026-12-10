# The Reserve page

`/reserve/<placeId>` on the phone (`features/reservations/screens/reserve-screen.tsx`): a full page, not a sheet. The guest asks for a table here; Mesita's agent then calls the place ([The three agents](three-agents.md)).

## The page

**The header** is not boxed: one row with Back (the previous step, or leave the page from the first), the place's small round photo, its name and, on the right, the **reservations-left pill**, then the thin red step segments with "When · 1 of 3" beside them. The pill reads "2 of 3 left" in grey; at none left it turns Reserve red, "None left", and opens the Mesita One step when Mesita One would help, otherwise "None left · Dec 1" (the reset day). It is not drawn while the plan is loading, when the read fails, or when the cap does not apply (a live table here). One screen per step, and a pinned red button that says the summary ("Next · Thu 19 20:00", then the Reserve button with the time and the party); closing a wizard the guest has not touched asks nothing, a guest's own change asks first. The steps:

- **When**: Date is a month calendar of every bookable day, Monday to Sunday, today with a dot, a day with no times dead. Time is one grid of every time still ahead of the place's clock, four chips a row, after-midnight times last. How flexible? sits at the foot of the Time box.
- **People**: the party size, and Notes (optional, no length limit).
- **Details**: first and last name, prefilled from the profile and editable, and **Call me back at**, the profile's phone, editable for this request only. With no phone the page says "Add a phone if you want us to call you back. Without one, answers come in the app." and the request goes out with app notifications only. With a phone, How should we tell you? follows (App · App + call, once for Reservation confirmed and once for Reservation not possible).
- **Test**, only while Who the agent calls is Test number or Guest's phone (the `test_call` flag of `consumer-plan-get`; a failed read leaves it out) and only on a new booking: a yellow warning that this is a test, Mesita will call the guest's number instead of the place, and the guest should pretend to be the waiter. The bar reads "Test · 4 of 4".

"Our AI agent will call this place to request the table." sits once, above the button that sends the request; it is not shown on Test, on Your table, on the Mesita One step or when the month is full.

**Your table.** When the guest already holds a live table here, Your table is the only step: the banner "You already have a table here · One table per place. Change it, or cancel it to book another.", then a pinned red **Change it** (opens the table's Reschedule page) over an outlined **Cancel it** (opens the table's page, where cancelling happens). One place holds one live table, so there is no second one to make. While the guest's tables are still being read, Next and Reserve wait with "Checking your reservations…", so a live table here is never missed.

**The Reserve red** is the brand's `reserve` colour, #DA3743, white text on it at 4.56:1 (`assets/brand/brand.json`, the phone's `colors.reserve`), used for every selected choice on the Reserve page, the step segments, the pill at none left and the Reserve button; never for errors and never for fake urgency.

## The done screen

"Reservation requested", one card of rows (Place with its photo, When, People), then a red dot and one line: "Mesita is calling [place] now"; in test mode "Mesita calls your number, not [place]. Answer as the waiter."; and once the page's re-read shows the new table parked for a later call, that table's note instead ("Mesita calls at …"). Under it, "We'll update this reservation once the place answers." with the reservations left this month, and a pinned red View reservation (the table's page, replacing the wizard so Back never returns to the form) over an outlined Done.

**Prepay now** (MESITA-6379): when the place sells vouchers, read the way the place screen's Offers tile reads them (`usePlaceMoney` and `mergeMoney`), a card under that line says "Prepay now, your +N% bonus is ready before you arrive." over an outlined Offers button that opens the place's Offers page. N is the Offers tile's number: the tile's best voucher (`rowOfferSlides`, MESITA-6374), the highest bonus among vouchers in `sell` that are not Sold out (`stock[key].state`), its catalog line's `bonus_cents / price_cents` rounded to a whole percent, ties broken by the preview order. When every voucher is Sold out the guest can't buy one, so the card is not shown. When the table is closer than that voucher's bonus wait (`bonus_after_sec`, 3 hours), it reads "Prepay now: pay with credit tonight, your +N% bonus is ready for your next visit." instead. A place that sells nothing, or nothing with a bonus, shows no card; the reservation itself does not change. Words in en, es-MX and pt-BR (`bookings.reserve.prepayBefore`, `prepayNextVisit`). Code: `features/reservations/prepay-nudge.ts`, over place-profile's `rowOfferSlides` (MESITA-6384).

## What a request carries

`consumer-reservation-create`, `_shared/reservations/reservation-book.ts`:

- the time (`reserved_at`, picked on the place's wall clock in its zone) and the party size, 1 to 10 (the database checks it too);
- the notes;
- the name the table is under (`guest_first_name`, `guest_last_name`, both required, 400 `name_required` otherwise; the place books the table under that name and the agents look it up by it);
- the callback phone, saved on the ticket as `consumer_phone` (a typed number must be whole, with its country code, else 400 `bad_phone`);
- How flexible?, Exact · ± 30 min · ± 1 hour, default ± 30 min, saved as `time_window_minutes` 0 | 30 | 60;
- How should we tell you?, saved as `confirm_notify` (Reservation confirmed) and `consumer_notify` (Reservation not possible), each `app` | `call`, both `app` when there is no phone.

`seating` exists on the ticket (`any` | `inside` | `outside` | `bar`); the page does not ask it, so tickets carry `any`. The name, the phone, How flexible? and How should we tell you? are set on a new request only, never on a change.

**One request, one reservation.** The form sends a `request_id`; sending the same request twice returns the first reservation, and a second live reservation at the same place, at any time, answers 409 `already_reserved`: one live table per place (`_shared/reservations/reservation-create.ts`).

## Days and hours

- **Days:** at most one calendar month ahead (`HORIZON_MONTHS` in the phone's `features/reservations/slots.ts`, `BOOKING_HORIZON_MONTHS` in `_shared/reservations/reservation-bounds.ts`; the server holds the same bound on create and on a change).
- **Hours:** when Mesita holds hours for the place, the time grid lists only times inside them, the last one 1 hour before closing, and a closed day is dead; there is no "looks closed" warning. A place with no hours offers 18:00–23:00.
- **No table 00:00–06:00, anywhere:** the opening hours still show, but the Reserve box, the time grid and the server never book those times. The server refuses a time outside the hours, and any time 00:00–06:00 even at a place with no hours, with 409 `place_closed` on `consumer-reservation-create` and `consumer-reservation-update` (`slotInHours` in `_shared/reservations/reservation-hours.ts`); a change that keeps its time is not judged. A new time the guest asks a2 for by phone is judged the same way (`guest-answer.ts`). **The place's own offers too** (MESITA-6605): a counter-offer time a1 reports in 00:00–06:00 or already past is never stored (`offerIsBookable` in `reservation-alternatives.ts`; a report left with no bookable time answers 422 and a1 asks the place for another), and a pick of one stored before that is refused: 409 `place_closed` in the app (`consumer-reservation-confirm`), and on a2's call the line «Mesita no reserva entre las 12 de la noche y las 6 de la mañana». One rule decides all of these: `inNightBan` in `reservation-hours.ts`.
- **The call does not wait for opening time:** the first call rings at once, open or closed ([The retry protocol](retry-protocol.md)).

## The cap inside the flow

`features/reservations/reserve-plan.ts`. The page reads `consumer-plan-get` once and shows the count in the header pill on every step. The cap applies when there is no live table here (a change never counts) and the server sent its flags (an older answer fails open); the server answers `cap_lifted: false` for every guest ([The monthly cap](reservation-cap.md)). When none are left and Mesita One would unblock the guest (Free and no own cap), the last step's button reads "Get more reservations" and opens the Mesita One step: the Mesita One card with its price, and Upgrade, which opens Stripe Checkout in an auth sheet (`startPlan` in `features/reservations/plan.ts`, `consumer-plan-start`). The page stays mounted under the sheet, so the half-made booking is still there when Checkout comes back with `?plan=cs_…`, read as paid, pending, failed or check failed (Try again). Otherwise the last step reads "You've used your N reservations this month. More on [day]." over a disabled "No reservations left this month". Views of Details, of the Mesita One step, and the Upgrade tap are the events `reserve_you_view`, `reserve_pro_shown` and `reserve_upgrade_tap`. Everything fails open, and `consumer-reservation-create` still enforces the cap at submit: a refusal with `reservation_limit_reached` reads the plan again, opens the Mesita One step when it helps, and otherwise shows the error with a "See your plan" link to Me › Plan.
