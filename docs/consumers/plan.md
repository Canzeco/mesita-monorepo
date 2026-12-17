# Plan: Free or Mesita One

Plan is the guest's subscription: **Free**, or **Mesita One** at US$1 a month.

**Mesita One is off at launch.** Every guest gets the same reservations a month, the number on Admin › System › Limits; Me has no Plan cell; the Reserve page never offers the upgrade; `/me/plan` (title Subscriptions) shows only the Premier a guest pays for places, reached from Settings › Subscriptions while there is one. The code stays behind `MESITA_ONE_ON` (`apps/mobile/shared/src/features/reservations/reserve-plan.ts`); to sell it again, turn that on and give Mesita One a limit of its own beside the guest's. The web landing does not list it.

What it is, for when it returns (Pato, 2026-12-14):

> **Mesita One** is Mesita's paid plan for guests: US$1 a month, cancel anytime. Free guests can make a few reservations each month; Mesita One raises that limit, so regulars can book as often as they eat out. Two more things come with it later. The first is **Mesita Bids**: name an amount, send it to up to 10 places, and the first place to accept gives you extra credits on top. The second is the **MCP connector**, which lets your own AI assistant search places, check your credits and book tables for you. Mesita One isn't for sale yet. When it opens, it's for the guests who use Mesita the most.

When on, it sets how many reservations the guest may make in a calendar month. The guest buys and ends it on Me › Plan, paying through Stripe Checkout; Mesita reads the subscription back from Stripe rather than waiting for a webhook.

## The value

`consumers.plan` is `free` or `premium` (a CHECK, default `free`). **"Mesita One" is a label only**: the stored value stays `premium` and code calls it Pro. Never rename the value to match the label.

No client writes Plan: `consumer-profile-update` answers 400 `field_not_writable` for it. An operator's grant (`premium` with no subscription) shows on Me › Plan with no action, but no console screen makes one.

## The reservation cap

`monthlyReservationCap()` (`_shared/reservations/reservation-cap.ts`) returns `consumers.reservation_cap_override` when set, else the number on Admin › System › Limits (`reservations_per_guest_month`), the same for both plans. The month is Mexico City's; every request counts whatever it became, and so does every change; only test ones stay out. The phone's Plan page draws the `cap` the server sends. The override (0–1000, 0 blocks reserving) is read but nothing writes it. How the Reserve page uses the cap is [The reservation cap](../reservations/reservation-cap.md).

## The money

- **Price:** `PRO_PRICE_CENTS` = 100, `PRO_CURRENCY` = `usd` (`_shared/consumers/guest-plan.ts`): US$1 a month, card only, product name "Mesita One".
- **Where it is billed:** on the guest's Stripe customer (`consumer_stripe_customers`) in Premier's Stripe mode, the same customer that pays Premier for places.
- **What the row keeps:** `plan_stripe_subscription`, `plan_livemode`, `plan_paid_until`, `plan_cancel_at_period_end`.

## The doors

- **`consumer-plan-get`** answers the plan, whether it is an operator grant, this month's `used` against `cap`, the price, `paid_until` and `cancel_at_period_end`. When a subscription is on file it first reads it back from Stripe (`syncPlan`), so a renewal or a cancel shows on open. With `session_id` (Checkout's return) it also says `confirmed`: `paid`, `pending` or `failed`. The Reserve page calls it with `light` to skip the Stripe read unless needed; it also carries `cap_override` (the guest has an override, so Mesita One must not be offered), `cap_lifted` (true only while that limit is switched off) and `test_call`.
- **`consumer-plan-start`** opens a Stripe Checkout (valid 30 minutes) that returns to the app with `plan=<session id>`. Nothing is granted here: `consumer-plan-get` grants Mesita One when Checkout comes back paid. It never sells twice: it first asks Stripe for a subscription on the guest's customer; a paying one is written to the row, an unpaid one is refused (`payment_pending`). A guest on Mesita One is refused (`already_pro`); one who cancelled gets the renewal back instead (`resumed: true`, no Checkout).
- **`consumer-plan-cancel`** stops renewals: the paid month runs out (`plan_paid_until`), then the guest is on Free. Nothing is refunded. It answers `not_subscribed` or 503 `stripe_unavailable` when it cannot.

Closing the account ends Mesita One at Stripe at once ([Closing an account](closing-an-account.md)).

## Me › Plan

`apps/mobile/shared/src/features/settings/screens/plan-screen.tsx`, on a white page. While Mesita One is off it draws only the Premier list below. When on:

Two photo boxes (MESITA-6959), one blue-hour street photo (`apps/mobile/shared/assets/plan/`): in colour behind Mesita One, washed grey behind Mesita Free.

- **Mesita Free:** the name, a black Current pill when it is the plan, "{cap} reservations a month · US$0", then this month: "{used} of {cap} reservations used", a red "Limit reached" pill at the cap, a bar and the reset day.
- **Mesita One:** on the colour photo, the name, its Current pill, the price a month, one line per perk (its reservations a month, then a Soon pill on each perk not built yet), and the action the guest's state calls for: Upgrade (Free), Renews · Cancel (paid), Keep (cancelled), or nothing (an operator's grant, or a payment still processing). The Reserve flow's Mesita One step keeps the older pink-band card (`mesita-one-card.tsx`).
- **Upgrade** opens Stripe Checkout in an auth sheet and comes back to `/me/plan?plan=<session>`. A pending payment is read again every 4 seconds, 15 times, then the page offers Check again.
- **Premier the guest pays for places**, under the card, only when the guest has such a subscription (`consumer-premier-subscriptions-list`): see [Premier](../premier/README.md).
