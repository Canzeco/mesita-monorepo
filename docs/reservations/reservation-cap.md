# The monthly cap and cancels

## The monthly cap

Free 3, Mesita One 10 reservations a month (`RESERVATION_CAP_BY_PLAN` in `_shared/reservations/reservation-cap.ts`; Me › Plan prints the cap the server answers), counted by Mexico City's calendar month. Cancelled, declined, unreachable, unresolved and test reservations (`is_test`) don't count. The count and the insert are one locked call (`reservation_insert_capped`), so two screens cannot both pass it. Over it: 409 `reservation_limit_reached`. How the Reserve page shows and offers it: [The Reserve page](reserve-page.md), The cap inside the flow.

- **Test reservations.** A reservation made while test mode is on (`reservations_config.testCall.enabled`, read by `bookedInTestMode` in `_shared/reservations/reservation-create.ts` with the call path's own reading: missing or malformed reads as on) is stored `is_test = true` by `reservation_insert_capped` (`p_is_test`, default false), so it stays out of the cap, the calendar feed and the plan's counts. It is still the guest's own table: it is listed in Upcoming and Past and its alternative or change is answered like any other (no guest door filters `is_test`).
- **Mesita One** is US\$1 a month, paid by Stripe subscription. The phone sells it: Me › Plan shows this month's use with the reset day, Free as one line, then the Mesita One card with the server's price (`price_cents`) and the action the guest's plan calls for: Upgrade (Free), Renews · Cancel (paid), Keep (cancelled) or nothing (an operator's grant, or a payment still processing). Upgrade opens Stripe Checkout in an auth sheet (`consumer-plan-start`, the phone's `features/reservations/plan.ts`). A Mesita One whose paid month ran out counts as Free. Me › Plan's usage card never reads "N of M" with N above M: over the cap it reads "N reservations used · limit M". Mesita One's Soon perks are Better prepay rates and the MCP connector; nothing grants them yet.
- **A guest's own cap** (`consumers.reservation_cap_override`, 0–1000, null = the plan's) wins over the plan's when it is set; no app or admin screen writes it, and the guest's own profile update refuses it.
- **No switch lifts the cap.** `consumer-plan-get` answers `cap_lifted: false` for every guest, kept for shipped phone builds.

## When a cancel lands

A cancel lands only on a live table (pending or confirmed): an already cancelled one answers `already: true`, a declined, unreachable or unresolved one 409 `final`, and one whose time has passed 409 `passed`, in every door: the app, a2, a3 and the place's lane (`cancelGate` in `_shared/reservations/agent-tools.ts`). How the cancel is written and what the place is told: [The paths, end to end](paths-end-to-end.md), A cancel by the guest.

A refused cancel's 409 also carries `say`, the line an agent speaks (`REFUSED_SAY`): a2's cancel, a3's guest lane and the place lane each go on a refusal to a step that says that line, never the error text, and never says the table was cancelled. Any other refusal (a caller whose number does not match, an error) gets a neutral line, "No pude hacer esa cancelación en esta llamada", that never implies the table exists (`CANCEL_REFUSED_GUEST`, `CANCEL_REFUSED_PLACE` in `reservationist/closing.ts`).

A reschedule is refused once the time has passed and is only from pending or confirmed.

**History.** The admin "Ignore the monthly cap" switch was retired on 2026-12-07 (MESITA-6329); the plan cap always applies.
