# The monthly cap and cancels

Every reservation is a real, metered phone call to a place, so a guest gets a fixed number of reservation requests a month, and a separate limit on how many they may create in a day. This page covers both limits, Mesita One (the guest's paid plan, off at launch), and when a cancel or a move is still allowed.

## The monthly cap

**10 reservation requests a month for every guest, and every request counts**, whatever it became: cancelled, declined and unanswered ones too. Only test reservations stay out, and a move costs nothing, because it changes the ticket it already has. The month is Mexico City's calendar month, whatever the place's zone.

**The number is set on Admin › System › Limits**, as "Reservation requests per guest" (`reservations_per_guest_month` in `app_limits`, beside the daily limit; [Limits](../admins/limits.md)). `monthlyReservationCap` in `_shared/reservations/reservation-cap.ts` reads it for every booking, so a saved number holds from the next one. Switched off, nothing caps the month. A booking that cannot read it is refused with a 500, since each one is a paid call.

The count, the one-live-table-per-place check and the insert are one locked database call, `reservation_insert_capped`, so two screens cannot both pass the cap. Over it: 409 `reservation_limit_reached` with the `limit`, and one hit on the Limits page.

**What the guest sees.** `consumer-plan-get` answers `cap` and `used` for the month. The phone draws them as one bar (`month-bar.tsx`): "3 of 10 reservations this month" on Me › Reservations › Limits, over what counts, and "7 of 10 reservations left this month" on Reserve's first step ([The Reserve page](reserve-page.md)). With none left both say "You've used your 10 reservations this month." and the day more come. On Reserve the bar is absent when the read fails or the limit is off (`cap_lifted: true`); Limits then offers a retry, or says there is no limit right now.

- **Mesita One** is the guest's paid plan, **off at launch**: US$1 a month by Stripe subscription (`PRO_PRICE_CENTS` in `_shared/consumers/guest-plan.ts`; stored as `consumers.plan = 'premium'`). While `MESITA_ONE_ON` is false (`apps/mobile/shared/src/features/reservations/reserve-plan.ts`), Me has no Plan cell, nothing offers the upgrade, and `/me/plan` shows only the Premier a guest pays for places. The server side stays: `consumer-plan-start` opens Stripe Checkout, `consumer-plan-cancel` ends it, a Mesita One whose paid month ran out counts as Free, and the cap is the same number for both plans. To sell it again, turn `MESITA_ONE_ON` on and give Mesita One a limit of its own beside the guest's. Its "Soon" perks (better prepay rates, an MCP connector) are not built: no connector, server or link table exists. The guest's account and plan as a whole: [Consumers](../consumers/README.md).
- **A guest's own cap.** `consumers.reservation_cap_override` (0 to 1000, null = the number on Limits) replaces it for that guest when set. No app or admin screen writes it, and the guest's own profile update refuses it.
- **Test reservations.** A reservation made while the console's test mode is on is stored `is_test = true` (`bookedInTestMode` in `_shared/reservations/reservation-create.ts`; a missing or malformed setting reads as on). It stays out of the cap, the calendar feed and the plan's counts, but it is still the guest's own table: listed in Tickets and answered like any other.

## The daily create limit

Each create rings a place on a paid call at once, so a guest's whole month could ring out in a minute. So `consumer-reservation-create` also takes one slot of `reservation_creates_per_guest_day`, a count per rolling 24 hours per guest, set on Admin › System › Limits ([Admins](../admins/README.md)). The slot is taken after every other gate, just before the insert (`takeDailyCreate` in `_shared/reservations/reservation-book-daily.ts`), and stays taken whatever the ticket does later; test bookings count too. It goes back only when the insert made no ticket (a replay, a live table already there, the monthly cap, an error). A ticket that was made but could not be read back keeps its slot: the place is still called, and the guest gets a 500 with `reservation_id`, so a retry of the same `request_id` replays it. A replay never takes a second slot. A take that cannot be checked refuses the create (500).

Over it: 409 `reservation_limit_reached` with `window: "day"` and `retry_at` (when a slot frees). The code is the monthly cap's, so every shipped app treats it as a cap refusal; the phone reads `window: "day"` first (`dailyLimitRefusal` in `features/reservations/api.ts`) and says "You've reached today's reservation limit. You can book again from {time}.", or "You've reached today's reservation limit. Try again later." without `retry_at`, with no Mesita One offer.

## When a cancel lands

A cancel lands only on a live table (pending or confirmed) whose time has not passed. The same gate runs at every door: the app, a2, a3 and the place's own call (`cancelGate` in `_shared/reservations/agent-tools.ts`):

| The ticket | Answer |
| --- | --- |
| already cancelled | `ok: true, already: true` |
| declined, unreachable or unresolved | 409 `final` |
| time already passed | 409 `passed` (a place's "cancel" of a past table is a no-show, which is [not built](not-built.md)) |

A pending ticket with an open counter-offer stays cancellable until the offer's deadline (`guestCancelUntilOf` in `_shared/reservations/reservation-guest-cancel.ts`), the same instant the list turns it Expired, so the button and the voice doors close together.

A refused cancel's 409 also carries `say`, the Spanish line an agent speaks (`REFUSED_SAY`): the agents never read the error text aloud and never say the table was cancelled. Any other refusal (a caller whose number does not match, an error) gets a neutral line that never implies the table exists (`CANCEL_REFUSED_GUEST`, `CANCEL_REFUSED_PLACE` in `reservationist/closing.ts`).

How the cancel is written and when the place is told: [The paths, end to end](paths-end-to-end.md).

## When a move lands

A reschedule (`consumer-reservation-update`) is allowed only on a pending or confirmed ticket whose time has not passed, and only a few times per reservation per day (a live tunable, `reservations_config.limits`; 429 past it). The new time passes the same checks as a new booking: the place takes reservations, the time is inside its hours and outside 00:00–06:00, within a month. A move never counts against the monthly cap.
