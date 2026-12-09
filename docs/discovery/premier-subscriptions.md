# Premier subscriptions

How [Premier](premier.md) becomes a yearly Stripe subscription (pricing plan step 2, 2026-12-08). **What runs today is the table, its one reader and the level** (MESITA-6461, MESITA-6464): a live row would set the place's level, but nothing writes a row yet, so every place reads `premier_active` false and its level still comes from the one-time years in [Premier purchases](premier-purchases.md). The checkout doors, the webhook handlers and the operator Edge Function land in their own issues (C7, C8, C10); each one rewrites this page.

## Why not `place_backings`

The business's own Premier purchase (`place_backings` pledges and `place_premier_periods`) was deleted with the business plans in migration `20261202213700` (MESITA-5423): a place was then never billed. This design differs in three ways:

- **The payer is a guest, not the place.** `payer_id` is the consumer who pays; paying never grants control of the place, only a verified claim does.
- **Stripe owns the period.** A row mirrors one Stripe subscription on Mesita's own account (`current_period_end`, `cancel_at_period_end`); Mesita stores no days and queues nothing.
- **One active row per place is a database rule**, not a check in an Edge Function: a second start for the same place is refused by a unique index before any Stripe call.

## The row

`public.premier_subscriptions`, EF-only (RLS on, no policy, nothing granted to `anon` or `authenticated`; clients call Edge Functions):

| Column | Meaning |
|---|---|
| `place_id` | the place; `on delete restrict` |
| `payer_id` | the guest who pays; history, so closing the account is a soft close (`HISTORY` in `delete-history-free.ts`) |
| `tier` | 1 = Pro, 2 = Max, the values of `places.premier_tier` |
| `status` | the table below |
| `stripe_subscription_id`, `stripe_checkout_session_id` | Stripe's ids, each unique |
| `flow_id` | the funnel flow (`funnel_events.flow_id`) |
| `expires_at` | a reservation's Checkout expiry |
| `starts_at`, `current_period_end` | the paid period |
| `cancel_at_period_end` | renewal off |

Indexes: `premier_subscriptions_one_active` (one active row per place), `premier_subscriptions_one_pending_scheduled` (one `pending_scheduled` per place), and (`status`, `current_period_end`) for the daily renewal and settle crons. The one writer is reserved in the ONE WRITER guard (`write-surface.test.ts`) for `_shared/premier/premier-subscriptions.ts`.

## Statuses

| Status | Kind | Active | Meaning |
|---|---|---|---|
| `pending_checkout` | reservation | yes | a Checkout is open for this place (30 minutes) |
| `pending_scheduled` | reservation | no | the owner's take-over Checkout is open; its own one-per-place index |
| `unknown` | reservation | yes | the Stripe call timed out; counted as active until reconciled |
| `active` | live | yes | paid and running |
| `past_due` | live | yes | a renewal failed; the tier holds through Stripe's retries |
| `scheduled` | future | no | the owner's subscription, starting at the payer's period end (Stripe `trialing`) |
| `canceled` | terminal | no | ended |
| `refunded_duplicate` | terminal | no | a second payment for an already active place, refunded in full |

**`premier_active(place_id)`** is true while the place has a row in one of the four active statuses. It is the one reader of "is Premier on": nothing else decides it. Service-role only.

## The level

`places.premier_tier` keeps one writer, `place_premier_recompute(place_id)` (MESITA-6464). It takes the higher of the running one-time year (`premier_manual_tier`, [Premier purchases](premier-purchases.md)) and the tier of the place's row in status `active` or `past_due`. Both sources are read until the last one-time year expires; then the pack queue is removed (C21).

- **Not `premier_active`.** That reader also counts `pending_checkout` and `unknown`, so a second Checkout is refused while one is open; an unpaid reservation grants no level. `pending_scheduled` and `scheduled` grant none either.
- **`past_due` keeps the level** while Stripe retries. `canceled` and `refunded_duplicate` drop it at the next recompute.
- **When.** The webhook handlers (C8) never write the level: they call `place_premier_recompute` for the place on every transition. `place_premiers_recompute_due()` (pg_cron `recompute-premier`, every 5 min) also sweeps every place with a live row, so a missed event reaches the place within one run, and every place with a level, so an ended row drops it.
- Premier only re-orders places that already pass the discovery quality floors ([Premier](premier.md#what-it-buys)); the multipliers are unchanged.

Pinned by `tests/database/premier_tier_subscriptions.test.sql`: pack + subscription gives the higher tier, a reservation grants nothing, `past_due` keeps the tier, `canceled` drops it, and the sweep reaches a subscription-only place.

## Stripe event → transition

Planned for the handlers (C8), under `mesita_kind` `premier_subscription` in `_shared/premier/platform-events.ts`, behind the `stripe_platform_events` replay guard. Each handler loads the row `FOR UPDATE` and rewrites it from Stripe, so events in any order land the same row.

| Event | Transition |
|---|---|
| `checkout.session.completed` | `pending_checkout` → `active` (or `pending_scheduled` → `scheduled`); a second paid row → `refunded_duplicate` |
| `checkout.session.expired` | the reservation row is deleted |
| `customer.subscription.updated` | rewrite tier, period, `cancel_at_period_end`; Stripe `past_due` → `past_due`; `trialing` → `active` retires the payer's row first |
| `customer.subscription.deleted` | → `canceled` |
| `invoice.paid` | `past_due` → `active`; the period moves on |
| `invoice.payment_failed` | `active` → `past_due` |
| `charge.refunded` | a full refund of the Premier line → `canceled`; a smaller refund changes nothing |
| `charge.dispute.created` | → `canceled` |

## Error codes

In the repo's EF error-body shape. `resync` (`admin-premier-ops`, C10) is the fix line of every webhook error code.

- <a id="premier_already_active"></a>`premier_already_active` 409: the place has an active row; someone may be completing payment.
- <a id="premier_pack_active"></a>`premier_pack_active` 409: a one-time 365-day year still runs; subscribe from its end.
- <a id="place_managed_by_owner"></a>`place_managed_by_owner` 403: the place is claimed by someone else.
- <a id="upgrade_blocked_past_due"></a>`upgrade_blocked_past_due` 409: Pro to Max is refused while `past_due`.
- <a id="price_key_not_default"></a>`price_key_not_default` 400: a price key other than `default`.
- <a id="owner_only"></a>`owner_only` 403: only the verified owner may act.
- <a id="checkout_create_failed"></a>`checkout_create_failed` 502: Stripe refused or timed out; carries `retryable` and `flow_id`.
- <a id="not_configured"></a>`not_configured` 503: a Stripe secret or price id is missing (the doors answer `stripe_unavailable` today; C7 picks one).

## Test harness

The test-mode harness (fixture place and payer, `stripe trigger` and `stripe events resend` commands, the read SQL) lands with the Stripe catalog (MESITA-6460). The table's own rules are pinned by `tests/database/premier_subscriptions.test.sql`.
