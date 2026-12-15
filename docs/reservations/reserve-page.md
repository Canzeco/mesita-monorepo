# The Reserve page

The Reserve page is where a guest asks for a table. It is a full page on the phone, `/reserve/<placeId>` (`apps/mobile/shared/src/features/reservations/screens/reserve-screen.tsx`), with one step per screen: **When**, **People**, **Details**, and a fourth, **Test**, only while calls are in test mode. Sending it creates a pending reservation and Mesita's agent rings the place at once. The server re-checks every rule the page shows, because a stale screen or a direct call never sees the page.

## The header and the foot

The one header of Pay, Tickets and Reserve (`TaskHeader`): **Cancel**, "Reserve" over the place's name, and one short segment for each step (When, People, Details), with no words; a screen reader hears "Step 1 of 3: When". Cancel leaves the page. Closing a page the guest has not touched asks nothing; closing after a change asks before discarding it.

A pinned red button at the foot carries the summary ("Next · Thu 19, 8:00 PM · 2 people", then on the last step "Reserve · Thu 19, 8:00 PM · 2 people"). From the second step a round arrow beside it, and Android's Back, go one step back. What went wrong, or why the button is closed, is said over it.

## The steps

Every question is a white box on the grey page.

- **When.** *Date* is a month calendar, Monday to Sunday, of every bookable day; today wears a dot and a day with no times is dead. *Time* is one grid of every time still ahead on the place's clock, five chips a row, with AM and PM said once over their own times (Portuguese uses the 24-hour clock and says neither). *How flexible?* sits under it: the range it means (8:00 PM at ± 30 min is 7:30 PM – 8:30 PM), then **Exact · ± 30 min · ± 1 hour** (default ± 30 min). Last, "N of M reservations left this month."
- **People.** *How many people?*, 1 to 10 in two rows of five, and *Anything they should know?*, an optional note with no length limit.
- **Details.** First and last name, prefilled from the profile and editable. **Call me back at**: the profile's phone, editable for this request only. With no phone the page says answers come in the app, and the request goes out with app news only. With a phone, **How should we tell you?** follows, once for *If they say yes* and once for *If they can't*, each **App** or **App + call**.
- **Test**, only while the console points calls away from the place (`test_call` from `consumer-plan-get`; a failed read leaves the step out) and only on a new booking: a yellow warning that Mesita will call the guest's own number instead of the place, and the guest should answer as the waiter.

"We call them for you · Our AI agent will call this place to request the table." closes Details. It is not shown in test mode or when the month is full.

**You already have a table here.** When the guest already holds a live table at this place, that is the only screen, with no segments: "One table per place. Change this one, or cancel it to book another.", that table's ticket, a red **Change it** (Move your table) and an outlined **Cancel it** (the table's page, where the cancel happens). Any other upcoming table at this place, one whose time just passed, is listed on When as "Your reservations here". While the guest's tables are still being read, Next and Reserve wait with "Checking your reservations…", so a live table is never missed.

**Move your table** (`reschedule-screen.tsx`) asks with the same day, time and people boxes, sends only what changed, and its button waits until something did.

**The Reserve red** is the brand's `reserve` colour, #DA3743 with white text (`assets/brand/brand.json`, the phone's `colors.reserve`). It marks every selected choice and the button that asks for the table; never errors, never fake urgency.

## Days and hours

- **Days:** at most one calendar month ahead, on the place's clock (`HORIZON_MONTHS` in the phone's `features/reservations/slots.ts`, `BOOKING_HORIZON_MONTHS` in `_shared/reservations/reservation-bounds.ts`). The server refuses a later time with 400 "Pick a time within the next month", and a past one with "Pick a time in the future."
- **Hours:** when Mesita holds the place's opening hours, the grid lists only times inside them, the last one hour before closing (`LAST_TABLE_MINUTES`), and a closed day is dead. A shift past midnight carries into the next day. A place with no hours offers 18:00–23:00 every half hour.
- **No reservations 00:00–06:00, anywhere.** The place's hours still show, but neither the page nor the server books a time between midnight and 6:00 on the place's clock, even at a place with no hours. One rule decides it everywhere: `inNightBan` in `_shared/reservations/reservation-hours.ts` (`NO_RESERVATIONS_BEFORE_MINUTE`), mirrored in the phone's `slots.ts`. The server refuses a time outside the hours or inside the ban with 409 `place_closed` (`slotInHours`) on `consumer-reservation-create` and `consumer-reservation-update`; a change that keeps its time is not judged again. The same ban covers a new time the guest asks a2 for by phone («Mesita no reserva entre las 12 de la noche y las 6 de la mañana»), and the place's own counter-offers: a time a1 hears in the ban or already past is never stored (`offerIsBookable`), and a pick of one is refused with 409 `place_closed`.
- **The call does not wait for opening time.** The first try rings at once, open or closed; later tries follow the place's hours ([Voice agent](../voice-agent/README.md)).

## What a request carries

`consumer-reservation-create`, with the fields checked in `_shared/reservations/reservation-book-input.ts` and the gates, the capped insert and the hand-off in `_shared/reservations/reservation-book.ts` (the daily limit in `reservation-book-daily.ts`, the insert's outcomes in `reservation-book-capped.ts`):

- `reserved_at`, picked on the place's wall clock in its time zone, and `party_size`, 1 to 10 (the database checks it too);
- `notes`;
- the name the table is under, `guest_first_name` and `guest_last_name`, both required (400 `name_required`); the place books the table under it and the agents find the booking by it;
- the callback phone, stored as `consumer_phone`; a typed number must be whole, with its country code (400 `bad_phone`);
- How flexible?, stored as `time_window_minutes` 0 | 30 | 60;
- How should we tell you?, stored as `confirm_notify` (If they say yes) and `consumer_notify` (If they can't), each `app` or `call`; both are `app` when there is no phone;
- `request_id`, one per request.

`seating` (`any` · `inside` · `outside` · `bar`) exists on the ticket but the page does not ask it, so tickets carry `any`. The name, phone, window and notify choices are set on a new request only, never on a change.

**The gates, in order.** A repeated `request_id` returns the reservation it already made (`replayed: true`), before any other gate. A live reservation at the same place, at any time, answers 409 `already_reserved`: one live table per place. Then the place must exist (404 `place_not_found`), have a finished profile (409 `profile_not_ready`), take reservations (409 `reservations_off`, [The place's side](place-side.md)), and be open at that time (409 `place_closed`); the time must be inside the horizon; the name must be whole; and the guest must be inside the monthly cap and the daily create limit ([The monthly cap and cancels](reservation-cap.md)). Mesita's own test guest (the account store reviewers use) may book only at a place marked as a test place (`refuseOutsideTestPlace`).

## The cap inside the page

The page reads the guest's plan once (`consumer-plan-get`, rules in `features/reservations/reserve-plan.ts`) and says the count on When, on Details and after sending. The count is not shown while the plan loads, when its read fails, or when the cap does not apply. The cap applies only when the guest has no live table here (a change never counts). Every check fails open; the server enforces the cap at submit anyway.

When none are left, the last step reads "You've used your N reservations this month. More on [day]." over a disabled "No reservations left this month".

A refusal at submit is read the same way: `reservation_limit_reached` reads the plan again and shows "You've reached this month's reservation limit." The daily limit is said as today's, with the time it frees.

**Mesita One is off** (`MESITA_ONE_ON` false in `reserve-plan.ts`), so `offerPro` never answers yes. Turned on, a Free guest with no personal cap who has none left gets **Get more reservations** on the last button (and under When's line), opening the Mesita One step: how many were used and when more come, the Mesita One card with its price, "Your table is saved here" with the half-made table, then **Upgrade to Mesita One** over **Not now**. Upgrade opens Stripe Checkout in an auth sheet (`startPlan` in `features/reservations/plan.ts`, `consumer-plan-start`); the page stays mounted under the sheet, so the half-made booking is still there when Checkout returns with `?plan=cs_…`, read as paid, pending, failed or check failed, and while a payment is being checked **Try again** is the only button. A refusal then opens that step when it helps, else adds "See your plan". The funnel events are `reserve_you_view`, `reserve_pro_shown` and `reserve_upgrade_tap`.

## Sent

Sent is the reservation's own ticket ([What each status shows](../tickets/ticket-steps.md)): its status as the server has it, read again live, the time, then Day, People and Under. While the place has not answered it says "Mesita is calling [place] now" and "We'll update this reservation once the place answers."; in test mode "Mesita calls your number, not [place]. Answer as the waiter."; and when the first call is parked, when Mesita calls. Until the server's row is read, or if that read fails, the ticket is grey, shows what was asked for, and has no status word. Under it, the reservations left this month, then a black **See reservation** (the table's page, replacing Reserve so Back never returns to the form) over an outlined **Done**.

**Prepay now.** When the place sells vouchers with a bonus that are not sold out, a green box says "Prepay now, your +N% bonus is ready before you arrive." beside **Buy** (the place's Offers page). N is the place's best voucher bonus, read exactly as the place screen's Offers tile reads it (`usePlaceMoney`, `mergeMoney`, `rowOfferSlides`). When the table is sooner than that voucher's bonus wait, it reads "Prepay now: pay with credit tonight, your +N% bonus is ready for your next visit." A place that sells nothing with a bonus shows no box. Code: `features/reservations/prepay-nudge.ts`. Vouchers themselves: [Vouchers](../vouchers/README.md).
