# Premier subscription views

How the owner and the payer see and steer a [Premier subscription](premier-subscriptions.md) (pricing plan step 11, MESITA-6473). Everything here is **behind the `premier_subscriptions` flag, which is off**: off, the reads add nothing and every door below answers 404 `not_available`, so Business › Premier and Me › Plan read exactly as before and the one-time years of [Premier purchases](premier-purchases.md) are still what the pages sell. The logic is `_shared/premier/subscription-manage.ts`; it writes nothing itself and goes through the one writer (`premier-subscriptions.ts`).

## Who steers renewal

The owner-over-payer rule, read from the place's live owner seat each time (no row changes when a claim lands or is revoked):

- **Nobody owns the place:** the payer steers renewal, from Me › Plan.
- **Someone owns it:** the owner steers it, from Business › Premier. The payer reads "Managed by the owner" and has no toggle (403 `place_managed_by_owner`). A payer who is also the owner keeps the toggle.
- **The owner turns renewal off on any live subscription of the place, but back on only when the owner pays it** (403 `not_payer`): Mesita never re-arms a guest's card on someone else's word. When a guest pays, the owner's way to keep Premier is to subscribe themselves once it ends (the take-over is [Premier subscription events](premier-subscription-events.md)).
- **A revoked claim** hands control back to the payer at the next read.

This rule cannot live in Stripe's Customer Portal, so the toggle is Mesita's and the Portal's cancellation is off.

## Business › Premier (the owner)

`business-premier-get` adds, with the flag on, `subscriptions: true` and `subscription`: the place's row in status `active` or `past_due` (in `STRIPE_MODE`'s universe), or null.

| Field | Meaning |
|---|---|
| `tier` | 1 Pro, 2 Max (the row's own tier, not an operator override) |
| `status` | `active` or `past_due` (the last payment failed; the tier holds through Stripe's retries) |
| `renews`, `period_end` | renewal on, and the renewal date (or the last day when renewal is off) |
| `price_cents`, `currency` | the tier's yearly price from Admin › Pricing (`premierPackCents`) |
| `payer` | `you` or `guest`, never a name |
| `can_toggle`, `can_turn_on` | the caller holds the live owner seat; and pays it too |
| `upgrade` | `available` for the owner who pays a Pro, `past_due` while the card failed, else null |

The Business Console (`/places/<id>/premier`, `PremierPanel`) then shows, under the plan card:

- **The subscription card:** "Your Premier Pro subscription", "Renews on Mar 4, 2027." or "Ends on Mar 4, 2027. Renewal is off.", the price a year, who pays, the **Renew every year** switch (`business-premier-renewal-set`; greyed when only the payer could turn it back on, with that line), **Upgrade to Max** and **Manage card and invoices** (only when the owner pays).
- **Upgrade to Max** calls `business-premier-start` with tier 2: the door's prorated swap ([Premier subscriptions](premier-subscriptions.md#the-doors), `always_invoice`, `pending_if_incomplete`). It answers at once ("Moving to Max…", the tier lands when Stripe confirms) or with the invoice to pay, which the page opens. `past_due` reads "update the card before moving to Max" (409 `upgrade_blocked_past_due`). No downgrade control: Max to Pro is renewal off, then Pro once it ends.
- **The plan cards** stop selling packs: with no subscription the owner reads **Subscribe to Pro** / **Subscribe to Max** (the same `business-premier-start`, which with the flag on opens a subscription Checkout), priced from the catalog, "Renews every year until you turn renewal off."; an editor reads "Only the owner manages the plan."; with a subscription the running tier reads Current plan. Back from Checkout before the cron net or the webhook lands the row, the page says the subscription shows within a few minutes.

**The phone's Business side** (`features/business/screens/premier-screen.tsx`) shows the same card (tier, date, price, who pays) with **Turn off renewal** for the owner, and nothing that buys or points to a payment: no renewal-on, no Upgrade to Max, no card and invoices; the plan cards' Subscribe reads the web's "not available here" line ([Store rules](../apps/mobile-app-store-rules.md), MESITA-6372).

## Me › Plan (the payer)

`consumer-premier-subscriptions-list` answers `{enabled, subscriptions}`: every row the caller pays in status `active`, `past_due` or `scheduled`, newest first, with `place_id`, `place_name`, `tier`, `status`, `renews`, `period_end`, `managed_by_owner` and `can_toggle`. Only the caller's own rows; flag off, `enabled: false` and none.

The phone's Me › Plan (`plan-screen.tsx`) draws a **Premier you pay for** card under Mesita One when the list has a row: **Premier Pro** / **Premier Max** (never bare Pro or Max, the guest's own Mesita One plans in `_shared/consumers/guest-plan.ts`), the place, "Renews Mar 4, 2027" or "Ends …. Renewal is off.", then **Turn off renewal** or **Turn renewal back on** (`consumer-premier-renewal-set`), or "Managed by the owner" once the place is claimed. A `scheduled` row (an owner's take-over) reads its start date and no toggle.

## The doors

| Function | Body | Answers |
|---|---|---|
| `business-premier-renewal-set` | `{place_id, renew}` | 403 `owner_only` (no live owner seat), 403 `not_payer` (on, for a guest's card), 404 `not_found` (no live row) |
| `consumer-premier-renewal-set` | `{subscription_id, renew}` | 404 `not_found` (not the caller's row), 409 `not_renewable` (not `active` or `past_due`), 403 `place_managed_by_owner` |
| `business-premier-portal-start` | `{return_url}` | `{url}`; 404 `no_customer`; 400 `return_url_invalid` (not a Mesita address) |
| `consumer-premier-subscriptions-list` | `{}` | the list above |

Both toggles: 400 `renew_invalid`; the same state again answers `changed: false` with no Stripe call; then `POST subscriptions/<id>` with `cancel_at_period_end`, and the row is rewritten from Stripe's answer through `applySubscription` → `premier_subscription_sync`, exactly as the webhook would (a failed write is logged; the webhook or a resync lands it). A missing key is 503 `not_configured`; Stripe's refusal or silence is 502 `stripe_unavailable` with `retryable`. Answer: `{ok, renews, period_end, changed}`.

**The Customer Portal.** `business-premier-portal-start` opens a Portal session for the caller's **own** Stripe customer, read from `consumer_stripe_customers` by the caller's id and `STRIPE_MODE`; the body never names a customer, so no caller can open another's. The Portal is for card changes and invoices: its configuration (a Stripe dashboard setting, test mode now, on the go-live checklist, MESITA-6475) has **cancellation and plan changes off**. The customer is the guest's one customer, shared with Mesita One and saved cards. There is no guest Portal door: the phone may not point to a payment page.

## Tests

`_shared/premier/subscription-manage.test.ts` (money rule): a non-owner (editor, stranger) is refused 403 `owner_only` before Stripe; the owner turns renewal off and on, Stripe first, then the row; a guest's card is turned off by the owner, never back on; the payer's toggle is refused after a claim and allowed before it, by an owner-payer and after a revoked claim; another guest's row reads 404; the Portal uses the caller's own customer and ignores a body `customer`; the flag off refuses every door. Pro to Max refused while `past_due` is pinned in `subscription-checkout.test.ts`.
