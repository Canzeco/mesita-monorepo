# Subscription views

**Being removed** (MESITA-7304): Premier is a one-time year, never a subscription (Pato, 2026-12-11, MESITA-6696). Business › Premier no longer shows the subscription card, its renewal toggle, Upgrade to Max or Manage card and invoices; the rest of this page goes with the server code.

Three places show a [Premier subscription](subscriptions.md): the owner's card on Business › Premier, the payer's **Premier you pay for** card on the phone's Me › Plan, and Stripe's Customer Portal for card and invoices. Each says what runs, until when, who pays and who may press the renewal toggle. **Behind the `premier_subscriptions` flag, off in production**: off, the reads add nothing and every door below answers 404 `not_available` (the list answers `enabled: false`), so the pages still sell [one-time years](purchases.md). The views and the Portal are `_shared/premier/subscription-manage.ts`, which writes nothing; the toggles are [Renewal control](renewal-control.md)'s doors, `business-premier-renewal` and `consumer-premier-renewal`.

## Who steers renewal

The views say who may press the toggle by the rule the doors enforce ([Renewal control](renewal-control.md#who-controls-renewal)), read from the place's live owner seat each time (no row changes when a claim lands or is revoked):

- **Nobody owns the place:** the payer, from Me › Plan.
- **Someone owns it:** the owner, from Business › Premier. The payer reads "Managed by the owner" and can still turn renewal off while it renews, never back on (403 `place_managed_by_owner`: the cardholder can always stop their card). A payer who is also the owner keeps the toggle.
- **The owner turns renewal off on any live subscription of the place, but back on only when the owner pays it** (403 `not_payer`): Mesita never re-arms a guest's card on someone else's word. The owner takes billing over from the period end instead (`take_over`).
- **A revoked claim** hands control back to the payer at the next read.

This rule cannot live in Stripe's Customer Portal, so the toggle is Mesita's and the Portal's cancellation is off.

## Business › Premier (the owner)

`business-premier-get` adds, with the flag on, `subscriptions: true` and `subscription`: the place's row in status `active` or `past_due` (in `STRIPE_MODE`'s universe), or null.

| Field | Meaning |
|---|---|
| `tier` | 1 Premier, 2 the retired Max (the row's own tier, not an operator override) |
| `status` | `active` or `past_due` (the last payment failed; the tier holds through Stripe's retries) |
| `renews`, `period_end` | renewal on, and the renewal date (or the last day when renewal is off) |
| `price_cents`, `currency` | the tier's yearly price from Admin › Payments (`premierPackCents`) |
| `payer` | `you` or `guest`, never a name |
| `can_toggle`, `can_turn_on` | the caller holds the live owner seat; and pays it too |
| `upgrade` | `available` for the owner who pays a Pro, `past_due` while the card failed, else null |

The Business Console (`/places/<id>/premier`, `PremierPanel`) then shows, under the plan card:

- **The subscription card:** `premier.sub.title` with `LEVEL_NAME[tier]`, which reads "Your Premier subscription" for tier 1 and "Your Max subscription" for Max (MESITA-7019), "Renews on Mar 4, 2027." or "Ends on Mar 4, 2027. Renewal is off.", the price a year, who pays, the **Renew every year** switch (`business-premier-renewal` with `action: renewal_on | renewal_off`; greyed when only the payer could turn it back on, with that line), **Upgrade to Max** and **Manage card and invoices** (only when the owner pays).
- **Upgrade to Max** shows while `upgrade` is `available` and calls `business-premier-start` with tier 2, which answers 400 `tier_retired` while Max is retired, so no swap runs. The swap it would start is the door's prorated one ([Premier subscriptions](subscriptions.md#the-doors), `always_invoice`, `pending_if_incomplete`). It answers at once ("Changing the plan. It shows here once Stripe confirms the payment.") or with the invoice to pay, which the page opens. `past_due` reads "The last payment failed: update the card first." (409 `upgrade_blocked_past_due`). No downgrade control: Max to Premier is renewal off, then Premier once it ends.
- **The plan cards** stop selling packs: with no subscription the owner reads **Subscribe to Premier** (`LEVEL_NAME` in `premier/premier-plans.ts`; the same `business-premier-start`, which with the flag on opens a subscription Checkout), priced from the catalog, "Renews every year until you turn renewal off."; an editor reads "Only the owner manages the plan."; with a subscription the running tier reads Current plan. Back from Checkout before the cron net or the webhook lands the row, the page says the subscription shows within a few minutes.

**The phone's Business side** (`features/business/screens/premier-screen.tsx`) shows the same card (tier, date, price, who pays) with **Turn off renewal** for the owner (`business-premier-renewal`, `renewal_off` only), and nothing that buys or points to a payment: no renewal-on, no Upgrade to Max, no card and invoices; the plan cards' Subscribe reads the web's "not available here" line ([Store rules](../mobile-app/store-rules.md)).

## Me › Plan (the payer)

`consumer-premier-subscriptions-list` answers `{enabled, subscriptions}`: every row the caller pays in status `active`, `past_due` or `scheduled`, newest first, with `place_id`, `place_name`, `tier`, `status`, `renews`, `period_end`, `managed_by_owner` and `can_toggle`. `can_toggle` says the toggle works the way it points: true while the row renews (the payer can always turn it off, a scheduled take-over included), and while it is off only when nobody else owns the place and the row is not `scheduled`. Only the caller's own rows; flag off, `enabled: false` and none.

The phone's Me › Plan (`plan-screen.tsx`) draws a **Premier you pay for** card under Mesita One when the list has a row: **Premier Pro** / **Premier Max** (never bare Pro or Max, the guest's own Mesita One plans in `_shared/consumers/guest-plan.ts`), the place, "Renews Mar 4, 2027" or "Ends …. Renewal is off.", then **Turn off renewal** or **Turn renewal back on** (`consumer-premier-renewal` with the row's `place_id` and `renewal_off` / `renewal_on`) when `can_toggle`, and "Managed by the owner" once the place is claimed (with **Turn off renewal** while it still renews). A `scheduled` row (an owner's take-over) reads its start date and **Turn off renewal**, which cancels it before its first charge ([Cancel a take-over](take-over.md#cancel-a-take-over)).

## The doors

| Function | Body | Answers |
|---|---|---|
| `business-premier-portal-start` | `{return_url}` | `{url}`; 404 `no_customer`; 400 `return_url_invalid` (not a Mesita address) |
| `consumer-premier-subscriptions-list` | `{}` | the list above |

The toggles call `business-premier-renewal` and `consumer-premier-renewal`: body `{place_id, action}`, answer `{ok, renews, status, current_period_end}`, refusals in [Renewal control](renewal-control.md#the-doors). The pages read `renews` and reload the view.

**The Customer Portal.** `business-premier-portal-start` opens a Portal session for the caller's **own** Stripe customer, read from `consumer_stripe_customers` by the caller's id and `STRIPE_MODE`; the body never names a customer, so no caller can open another's. The Portal is for card changes and invoices: its configuration (a Stripe dashboard setting, set in test mode; the live account needs the same before the flag goes on) has **cancellation and plan changes off**. The customer is the guest's one customer, shared with Mesita One and saved cards. There is no guest Portal door: the phone may not point to a payment page.

## Tests

`_shared/premier/subscription-manage.test.ts` (money rule): the Portal uses the caller's own customer and ignores a body `customer`; the flag off refuses it before Stripe; the views give Upgrade to Max only to the owner who pays a Pro, `can_turn_on` only to the owner who pays, and "Managed by the owner" to a payer after a claim. The toggle itself, `not_payer` included, is pinned in `renewal-control.test.ts`. Pro to Max refused while `past_due` is pinned in `subscription-checkout.test.ts`.
