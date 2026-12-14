# The monthly cap and cancels

Every reservation is a real, metered phone call to a place, so a guest gets a fixed number of reservation requests a month, and a separate limit on how many they may create in a day. This page covers both limits, Mesita One (the paid plan that raises the monthly one), and when a cancel or a move is still allowed.

## The monthly cap

**10 reservations a month for every guest** (Free 10, Mesita One 10 since MESITA-6959, while Mesita One is off; was Free 3) (`RESERVATION_CAP_BY_PLAN` in `_shared/reservations/reservation-cap.ts`), counted by Mexico City's calendar month whatever the place's zone. Cancelled, declined, unreachable and unresolved reservations don't count (`UNCOUNTED_STATES`), nor do test reservations. The count, the one-live-table-per-place check and the insert are one locked database call, `reservation_insert_capped`, so two screens cannot both pass the cap. Over it: 409 `reservation_limit_reached` with the `limit`. How the Reserve page shows and sells it: [The Reserve page](reserve-page.md).

- **Mesita One** is the guest's paid plan: US$1 a month by Stripe subscription (`PRO_PRICE_CENTS` in `_shared/consumers/guest-plan.ts`; stored as `consumers.plan = 'premium'`). Me › Plan shows this month's use and the reset day, Free as one line, then the Mesita One card with the server's price and the action the guest's state calls for: Upgrade (Free), Renews · Cancel (paid), Keep (cancelled but still paid) or nothing (an operator's grant, or a payment still processing). Upgrade opens Stripe Checkout in an auth sheet (`consumer-plan-start`); cancelling is `consumer-plan-cancel`. A Mesita One whose paid month ran out counts as Free; before refusing, the create reads Stripe once so a renewal already charged never blocks. Over the cap, Me › Plan's usage line never reads "N of M" with N above M; it says the used count and the limit. The card's "Soon" perks (better prepay rates, an MCP connector) are not built: no connector, server or link table exists. The guest's account and plan as a whole: [Consumers](../consumers/README.md).
- **A guest's own cap.** `consumers.reservation_cap_override` (0 to 1000, null = the plan's) replaces the plan's number for that guest when set. No app or admin screen writes it, and the guest's own profile update refuses it.
- **Test reservations.** A reservation made while the console's test mode is on is stored `is_test = true` (`bookedInTestMode` in `_shared/reservations/reservation-create.ts`; a missing or malformed setting reads as on). It stays out of the cap, the calendar feed and the plan's counts, but it is still the guest's own table: listed in Tickets and answered like any other.
- **No switch lifts the cap.** `consumer-plan-get` answers `cap_lifted: false` for every guest, kept for shipped phone builds. The admin "Ignore the monthly cap" switch was retired on 2026-12-07; do not rebuild it.

## The daily create limit

A cancelled reservation gives its monthly slot back, so create → cancel could loop across many places, each create ringing a place on a paid call. So `consumer-reservation-create` also takes one slot of `reservation_creates_per_guest_day`, a count per rolling 24 hours per guest, set on Admin › System › Limits ([Admins](../admins/README.md)). The slot is taken after every other gate, just before the insert (`takeDailyCreate` in `_shared/reservations/reservation-book.ts`), and stays taken whatever the ticket does later; test bookings count too. It goes back only when the insert made no ticket (a replay, a live table already there, the monthly cap, an error). A ticket that was made but could not be read back keeps its slot: the place is still called, and the guest gets a 500 with `reservation_id`, so a retry of the same `request_id` replays it. A replay never takes a second slot. A take that cannot be checked refuses the create (500).

Over it: 409 `reservation_limit_reached` with `window: "day"` and `retry_at` (when a slot frees). The code is the monthly cap's, so every shipped app treats it as a cap refusal; the phone reads `window: "day"` first (`dailyLimitRefusal` in `features/reservations/api.ts`) and says "You've reached today's reservation limit. You can book again from {time}.", or "Try again later." without `retry_at`, with no Mesita One offer.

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
