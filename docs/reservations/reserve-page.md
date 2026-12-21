# The Reserve page

The Reserve page is where a guest asks for a table. It is a full page on the phone, `/reserve/<placeId>` (`apps/mobile/shared/src/features/reservations/screens/reserve-screen.tsx`), with one step per screen: **When**, **People**, and a third, **Test**, only while calls are in test mode. Sending it creates a pending reservation and Mesita's agent rings the place at once. The server re-checks every rule the page shows, because a stale screen or a direct call never sees the page.

## The header and the foot

The one header of Pay, Tickets and Reserve (`TaskHeader`): **Cancel**, "Reserve" over the place's name, and one short segment for each step (When, People), with no words; a screen reader hears "Step 1 of 2: When". Cancel leaves the page. Closing a page the guest has not touched asks nothing; closing after a change asks before discarding it.

A pinned red button at the foot carries the summary ("Next · Thu 19, 8:00 PM · 2 people", then on the last step "Reserve · Thu 19, 8:00 PM · 2 people"). From the second step a round arrow beside it, and Android's Back, go one step back. What went wrong, or why the button is closed, is said over it. **No step's button opens before its answers are in** (Pato, 2026-12-17, MESITA-7256): a day and a time on When; the note is always optional.

## The steps

Every question is a white box on the grey page. Its choices are white with a thin outline, the note field's, and the system's pink with dark words when chosen, as the main Button (MESITA-7621); grey is the page's alone (Pato, MESITA-7401). Days are 16pt-corner tiles, times and How flexible capsules; this month's bar is an `ink` fill on a `fill-strong` capsule; an offered time's ring is `ink` (the design system, [Docs › Design](../design/design-system.md)). A choice that cannot be picked has no outline. The page never asks for a phone or how to be told: Mesita tells the guest in the app, with a push.

- **When.** On top, this month's bar: "7 of 10 reservations left this month" ([The monthly cap](reservation-cap.md)). *Date* and *Time* are one sideways row each (`side-row.tsx`), running to the box's edges with the picked chip kept in the middle: every bookable day with its weekday and month, a day with no times dead, and the month under the finger beside the title; then every time still ahead on the place's clock, with AM or PM said once beside the title, or on each chip when the day has both. *How flexible?* sits under it: the range it means (8:00 PM at ± 30 min is 7:30 PM – 8:30 PM), then **Exact · ± 30 min · ± 1 hour** (default ± 30 min).
- **People.** *How many people?*, 1 to 10 in two rows of five, and *Anything they should know?*, an optional note with no length limit.
- **Test**, only while the console points calls away from the place (`test_call` from `consumer-plan-get`; a failed read leaves the step out) and only on a new booking: a yellow warning that Mesita will call a test phone instead of the place, and the guest should answer as the waiter. A guest whose account has no phone reads that the console's test number rings instead.

**The name** is never asked: the table is under the guest's own first and last name, which [sign-up](../sign-in/onboarding.md) asks and Me › Profile edits. Until the profile is read the last button says "Checking your reservations…"; a failed read makes it **Try again**.

**We call them for you** closes People (`agent-calls.tsx`): our AI phone agent calls the place and asks for the table, and a notification comes as soon as it is settled. While this phone's notifications are off it carries **Allow notifications**, or after a no **Open Settings** ([Turning them on](../notifications/me-notifications.md)); once on, it says to keep them on. It is not shown when the month is full.

**You already have a table here.** When the guest already holds a live table at this place, that is the only screen, with no segments: "One table per place. Change this one, or cancel it to book another.", that table's ticket, a red **Change it** (Move your table) and an outlined **Cancel it** (the table's page, where the cancel happens). Any other upcoming table at this place, one whose time just passed, is listed on When as "Your reservations here". While the guest's tables are still being read, Next and Reserve wait with "Checking your reservations…", so a live table is never missed.

**Move your table** (`reschedule-screen.tsx`) asks everything Reserve asks, on one page with the booked answers filled in (Pato, MESITA-7256): day, time, how flexible, people and the note. It sends what changed and how flexible it is, and its button waits until something did. It says a change counts as one of the month's reservations.

**The Reserve red** is the brand's `reserve` colour, #DA3743 with white text (`assets/brand/brand.json`, the phone's `colors.reserve`). It marks every selected choice and the button that asks for the table; never errors, never fake urgency.

## Days and hours

- **Days:** at most one calendar month ahead, on the place's clock (`HORIZON_MONTHS` in the phone's `features/reservations/slots.ts`, `BOOKING_HORIZON_MONTHS` in `_shared/reservations/reservation-bounds.ts`). The server refuses a later time with 400 "Pick a time within the next month", and a past one with "Pick a time in the future."
- **Hours:** when Mesita holds the place's opening hours, the grid lists only times inside them, the last one hour before closing (`LAST_TABLE_MINUTES`), and a closed day is dead. A shift past midnight carries into the next day. A place with no hours offers 18:00–23:00 every half hour.
- **No reservations 00:00–06:00, anywhere.** The place's hours still show, but neither the page nor the server books a time between midnight and 6:00 on the place's clock, even at a place with no hours. One rule decides it everywhere: `inNightBan` in `_shared/reservations/reservation-hours.ts` (`NO_RESERVATIONS_BEFORE_MINUTE`), mirrored in the phone's `slots.ts`. The server refuses a time outside the hours or inside the ban with 409 `place_closed` (`slotInHours`) on `consumer-reservation-create` and `consumer-reservation-update`; a change that keeps its time is not judged again. The same ban covers the place's own counter-offers: a time a1 hears in the ban or already past is never stored (`offerIsBookable`), and a pick of one is refused with 409 `place_closed`.
- **The call does not wait for opening time.** The first try rings at once, open or closed; later tries follow the place's hours ([Voice agent](../voice-agent/README.md)).

## What a request carries

`consumer-reservation-create`, with the fields checked in `_shared/reservations/reservation-book-input.ts` and the gates, the capped insert and the hand-off in `_shared/reservations/reservation-book.ts` (the insert's outcomes in `reservation-book-capped.ts`):

- `reserved_at`, picked on the place's wall clock in its time zone, and `party_size`, 1 to 10 (the database checks it too);
- `notes`;
- the name the table is under, `guest_first_name` and `guest_last_name`, both required (400 `name_required`); the place books the table under it and the agents find the booking by it;
- How flexible?, stored as `time_window_minutes` 0 | 30 | 60;
- `request_id`, one per request.

**App only.** An older phone build's `confirm_notify` and `consumer_notify` are ignored; the columns are gone (MESITA-7296). A `consumer_phone` it sends must still be whole, with its country code, else 400 `bad_phone`; nothing rings it ([Mesita never phones the guest](guest-side.md#mesita-never-phones-the-guest)).

`seating` (`any` · `inside` · `outside` · `bar`) exists on the ticket but the page does not ask it, so tickets carry `any`. The name is set on a new request only, never on a change. A change carries the window too, also for a table the place already holds; one that sends none (an older build) asks the exact time.

**The gates, in order.** A repeated `request_id` returns the reservation it already made (`replayed: true`), before any other gate. A live reservation at the same place, at any time, answers 409 `already_reserved`: one live table per place. Then the place must exist (404 `place_not_found`), have a finished profile (409 `profile_not_ready`), take reservations (409 `reservations_off`, [The place's side](place-side.md)), and be open at that time (409 `place_closed`); the time must be inside the horizon; the name must be whole; and the guest must be inside the monthly cap ([The monthly cap and cancels](reservation-cap.md)). Mesita's own test guest (the account store reviewers use) may book only at a place marked as a test place (`refuseOutsideTestPlace`).

## The cap inside the page

The page reads the guest's plan once (`consumer-plan-get`, rules in `features/reservations/reserve-plan.ts`) and says the count in When's bar and after sending. The count is not shown while the plan loads, when its read fails, or when the limit is off. The cap applies only when the guest has no live table here. Every check fails open; the server enforces the cap at submit anyway.

When none are left, the bar reads "You've used your N reservations this month." and "More on [day].", and the button is a disabled "No reservations left this month" from the first step on.

A refusal at submit is read the same way: `reservation_limit_reached` reads the plan again and goes back to the first step, where the bar says it; if that read still shows some left, the page says "You've reached this month's reservation limit."

**Mesita One is off** (`MESITA_ONE_ON` false in `reserve-plan.ts`), so `offerPro` never answers yes. Turned on, a Free guest with no personal cap who has none left gets **Get more reservations** on the button, opening the Mesita One step: how many were used and when more come, the Mesita One card with its price, "Your table is saved here" with the half-made table, then **Upgrade to Mesita One** over **Not now**. Upgrade opens Stripe Checkout in an auth sheet (`startPlan` in `features/reservations/plan.ts`, `consumer-plan-start`); the page stays mounted under the sheet, so the half-made booking is still there when Checkout returns with `?plan=cs_…`, read as paid, pending, failed or check failed, and while a payment is being checked **Try again** is the only button. A refusal then opens that step when it helps, else adds "See your plan". The funnel events are `reserve_pro_shown` and `reserve_upgrade_tap`; `reserve_you_view` is sent only by builds that still ask the name.

## Sent

Sent is the reservation's own ticket ([What each status shows](../tickets/ticket-steps.md)): its status as the server has it, read again live, the time, then Day, People and Under. While the place has not answered it says "Mesita is calling [place] now" and "You get a notification as soon as it's settled.", with the same button in a box while notifications are off; in test mode "This is a test. Mesita calls a test phone, not [place]. Answer as the waiter."; and when the first call is parked, when Mesita calls. Until the server's row is read, or if that read fails, the ticket is grey, shows what was asked for, and has no status word. Under it, the reservations left this month (not after a test booking), then a black **See reservation** (the table's page, replacing Reserve so Back never returns to the form) over an outlined **Done**.

**Prepay now.** When the place sells vouchers with a bonus that are not sold out, a green box says "Prepay now, your +N% bonus is ready before you arrive." beside **Buy** (the place's Offers page). N is the place's best voucher bonus, read exactly as the place screen's Offers tile reads it (`usePlaceMoney`, `mergeMoney`, `rowOfferSlides`). When the table is sooner than that voucher's bonus wait, it reads "Prepay now: pay with credit tonight, your +N% bonus is ready for your next visit." A place that sells nothing with a bonus shows no box. Code: `features/reservations/prepay-nudge.ts`. Vouchers themselves: [Vouchers](../vouchers/README.md).
