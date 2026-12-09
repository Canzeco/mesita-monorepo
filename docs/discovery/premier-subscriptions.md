# Premier subscriptions

How [Premier](premier.md) becomes a yearly Stripe subscription (pricing plan step 2, 2026-12-08). **What runs today:** the table, its one reader and the level (MESITA-6461, MESITA-6464), the checkout doors (MESITA-6462) and the webhook handlers with their cron net (MESITA-6463), all **behind the `premier_subscriptions` flag, which is off**. Off, the doors keep selling the one-time years of [Premier purchases](premier-purchases.md) and no row is written, so every place reads `premier_active` false and its level still comes from those one-time years. The handlers also wait on Mesita's webhook signing secret (MESITA-5691, needs Pato): until it is set, `webhook-stripe-platform-event` answers 503 `not_configured` to every delivery and the cron net is the only settler. The operator's hand on a row is `admin-premier-ops` (MESITA-6465, [below](#operator-actions)).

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
| `livemode` | the Stripe mode of the row's session and subscription (MESITA-6462); admin reset counts a live row as live money |
| `stripe_refund_id` | the refund of a duplicate payment (`refunded_duplicate`, MESITA-6463) |
| `tier_override`, `tier_override_until` | an operator's tier for a live row, counted until the date (MESITA-6465, [Operator actions](#operator-actions)); both set or both null |

Indexes: `premier_subscriptions_one_active` (one active row per place), `premier_subscriptions_one_pending_scheduled` (one `pending_scheduled` per place), and (`status`, `current_period_end`) for the daily renewal and settle crons. The one writer is `_shared/premier/premier-subscriptions.ts` (ONE WRITER guard, `write-surface.test.ts`): the doors, the webhook handlers, the cron net and `admin-premier-ops` write through it.

## Statuses

| Status | Kind | Active | Meaning |
|---|---|---|---|
| `pending_checkout` | reservation | yes | a Checkout is open for this place (31 minutes) |
| `pending_scheduled` | reservation | no | the owner's take-over Checkout is open; its own one-per-place index |
| `unknown` | reservation | yes | the Stripe call timed out; counted as active until reconciled |
| `active` | live | yes | paid and running |
| `past_due` | live | yes | a renewal failed; the tier holds through Stripe's retries |
| `scheduled` | future | no | the owner's subscription, starting at the payer's period end (Stripe `trialing`) |
| `canceled` | terminal | no | ended |
| `refunded_duplicate` | terminal | no | a second payment for an already active place, refunded in full |

**`premier_active(place_id)`** is true while the place has a row in one of the four active statuses. It is the one reader of "is Premier on": nothing else decides it. Service-role only.

## The doors

`consumer-premier-refill-start` (the guest app's Upgrade page) and `business-premier-start` (the Business app; Google sign-in, owner seat, `genesis_premier_plans`) both run `startRefill`; with `premier_subscriptions` on it hands the start to `startPremierSubscription` (`_shared/premier/subscription-checkout.ts`). Turning the flag on stops the 365-day packs, the `renew` and `upgrade` kinds and partner codes at both doors; the reads (`consumer-premier-refill-get`, `business-premier-get`) still show the packs until the subscription surface (C18). One start, in this order, nothing written before the checks pass:

1. **The body.** `{place_id, tier, return_url, price_key?}`. A `price_key` other than `default` is 400 `price_key_not_default`; a partner code is refused `partner_codes_off` (referral codes do not apply to Premier).
2. **The place**: `not_found`, `archived`, `unlisted`, as the packs.
3. **Who may pay**: anyone signed in while nobody owns the place, then only its owner (403 `owner_only`; claim-gated upgrades are MESITA-6467).
4. **Stripe's key**: missing, 503 `not_configured` with `env_var` (the pack path still answers `stripe_unavailable`).
5. **A one-time year still running** (`place_manual_premier`): 409 `premier_pack_active`, "Your current Premier year runs until Jun 1, 2027; you can subscribe from then", with `ends_at`.
6. **The place's active row.** `active` or `past_due`: 409 `premier_already_active`, except Max asked over Pro (below). A reservation of another payer whose Checkout is still live: 409 `premier_already_active` with `retry_after` (its `expires_at`), before any Stripe call. The same payer pressing again for the same tier gets their open Checkout back (`resumed: true`); for the other tier, their open Checkout is closed and this start goes on. A reservation whose Checkout expired, or that has had no session for two minutes and none is found among its payer's sessions by `flow_id`, is deleted and this start goes on (restart after expiry).
7. **The price**: Admin › Pricing's, read strictly (503 `prices_unavailable`), charged as the stored yearly Price (`platform_stripe_prices`, [The Stripe catalog](stripe-catalog.md)). No stored Price for that amount never stops the sale: the line is `price_data` at the saved amount, recurring yearly, on the stored Product or an inline one, and the door logs `catalog_price_missing`.
8. **The reservation, then Stripe.** A `pending_checkout` row (new `flow_id`, `expires_at` 31 minutes out: Stripe's 30-minute minimum plus room for retries, which send the same `expires_at`), then `POST checkout/sessions` in mode `subscription`, card only, `Idempotency-Key` = the reservation id. Metadata on the Session and on `subscription_data.metadata`: `mesita_kind=premier_subscription`, `place_id`, `payer_id`, `flow_id`, plus `reservation_id` and `tier`. Success: the session id lands on the row, the answer is `{ok: true, url, mode: "subscription", flow_id, expires_at}`; Checkout returns to `return_url?refill=<session>` (the apps' existing return).
9. **Stripe fails.** A 4xx (except 409): the row is deleted, 502 `checkout_create_failed`, `retryable` false (true for 429), with `flow_id`. A timeout, a 5xx or a 409: the row becomes `unknown` (still active), the payer's sessions are searched by `flow_id`, and only if none is found is the call sent again with the same key, at most twice; still nothing, 502 `checkout_create_failed`, `retryable` true, and the row stays `unknown` until the next start settles it (step 6).

Two starts at once both pass the read in step 6; the one-active index lets one insert through and the other answers 409 `premier_already_active`, never a second Checkout.

**Pro to Max** on an `active` Pro subscription: only for the place's verified owner who also pays it (otherwise 403 `owner_only`: Stripe charges only the payer's card), refused 409 `upgrade_blocked_past_due` while `past_due`. The door swaps the subscription's item to the yearly Max Price with `proration_behavior: always_invoice` and `payment_behavior: pending_if_incomplete`, and answers `{ok: true, upgraded, pending, url?}` (`url` is the invoice to pay when Stripe holds the change as a pending update). The door never writes the tier: the webhook does when Stripe confirms (C8), and a second update then clears `cancel_at_period_end`.

A reservation left behind is settled by the next start on the place (step 6) or by the cron net ([below](#the-cron-net)), whichever comes first.

## The level

`places.premier_tier` keeps one writer, `place_premier_recompute(place_id)` (MESITA-6464). It takes the higher of the running one-time year (`premier_manual_tier`, [Premier purchases](premier-purchases.md)) and the tier of the place's row in status `active` or `past_due`: that row's `tier_override` while `tier_override_until` is in the future, else its own tier. Both sources are read until the last one-time year expires; then the pack queue is removed (C21).

- **Not `premier_active`.** That reader also counts `pending_checkout` and `unknown`, so a second Checkout is refused while one is open; an unpaid reservation grants no level. `pending_scheduled` and `scheduled` grant none either.
- **`past_due` keeps the level** while Stripe retries. `canceled` and `refunded_duplicate` drop it at the next recompute.
- **When.** The webhook handlers never write the level: every transition of a row (`premier_subscription_sync`, `premier_subscription_mark_duplicate`) calls `place_premier_recompute` for its place in the same transaction. `place_premiers_recompute_due()` (pg_cron `recompute-premier`, every 5 min) also sweeps every place with a live row, so a missed event reaches the place within one run, and every place with a level, so an ended row drops it.
- Premier only re-orders places that already pass the discovery quality floors ([Premier](premier.md#what-it-buys)); the multipliers are unchanged.

Pinned by `tests/database/premier_tier_subscriptions.test.sql`: pack + subscription gives the higher tier, a reservation grants nothing, `past_due` keeps the tier, `canceled` drops it, and the sweep reaches a subscription-only place.

## Stripe event → transition

The webhook that drives every row, its event → transition table, the duplicate-payment refund, the take-over, the payer's account close, the webhook contract and its `error_code`s on `stripe_platform_events`, and the cron net, are [Premier subscription events](premier-subscription-events.md) (MESITA-6463).

## Operator actions

`admin-premier-ops` (MESITA-6465), super-admins only, is the operator's hand on a row: Admin › Pricing › **Premier subscriptions** (`PremierOpsCard.tsx`) lists a place's rows (or the newest 50 of every place) with status, tier, period end, override and Stripe ids, and offers each action on its row. Every action writes an `admin_operator_events` row: `verb` `edit`, `source` `admin-premier-ops`, `actor_user_id` (who), `created_at` (when), and `detail` `{action, row_id, before, after, note}` (ids and state only). A failed resync is logged `failed` with the error. A row of the other Stripe mode is refused 409 `other_mode`; no Stripe key, 503 `not_configured` with `env_var`.

- **`resync`** `{row_id, note?}`: the subscription and its latest invoice are read back from Stripe and handed to `premier_subscription_sync` through the webhook's own `applySubscription`, as an event would be (a duplicate refund it triggers is keyed `admin-resync-<row_id>`, so a second run returns the same refund). A reservation with no subscription is settled as the cron net settles it: a paid Checkout lands, an open one is left (`checkout_open`), a row younger than two minutes with no Checkout is left (`too_new`), any other is deleted. Idempotent: run twice, the same row. The answer carries Stripe's status, the latest invoice and the row before and after. **This is the fix line of every webhook error code** ([Premier subscription events](premier-subscription-events.md#the-webhook-contract)).
- **`release_reservation`** `{row_id, note}`: deletes a stuck `pending_checkout`, `pending_scheduled` or `unknown` row after checking Stripe. A paid Checkout is refused 409 `checkout_paid` (resync lands it); an open one is closed first (`checkout/sessions/…/expire`; Stripe refusing is `checkout_paid` too); a row that moved meanwhile is 409 `row_moved`; a live row is 409 `not_a_reservation`.
- **`set_tier_override`** `{row_id, tier: 1 | 2 | null, until, note}`: the tier a live row (`active`, `past_due`) grants until `until` (in the future, at most 366 days out), or `tier: null` to clear it. One SQL call, `premier_subscription_set_override`, locks the row, writes the override, recomputes the place's level and writes the audit row in the same transaction. Any other status is 409 `not_live`: an override never grants a level to a place with no paid subscription. Stripe is not changed, and a resync keeps the override; one past its date stops counting at the next recompute (the 5-minute sweep reaches every place with a level).

Pinned by `_shared/premier/admin-premier-ops.test.ts` (a non-operator gets 403 and nothing is read; resync twice leaves the same row and only reads Stripe; a paid Checkout is never released) and `tests/database/premier_subscription_admin_ops.test.sql` (the override counts only on a live row and only until its date, with its audit row; the same Stripe state synced twice leaves the same row).

## Error codes

In the repo's EF error-body shape. `resync` ([Operator actions](#operator-actions)) is the fix line of every webhook error code ([Premier subscription events](premier-subscription-events.md#the-webhook-contract)).

- <a id="premier_already_active"></a>`premier_already_active` 409: the place has an active row; someone may be completing payment.
- <a id="premier_pack_active"></a>`premier_pack_active` 409: a one-time 365-day year still runs; subscribe from its end.
- <a id="place_managed_by_owner"></a>`place_managed_by_owner` 403: the place is claimed by someone else. Reserved for the claim-gated upgrade flow (MESITA-6467); the doors answer `owner_only` there today, the code the apps already show.
- <a id="upgrade_blocked_past_due"></a>`upgrade_blocked_past_due` 409: Pro to Max is refused while `past_due`.
- <a id="price_key_not_default"></a>`price_key_not_default` 400: a price key other than `default`.
- <a id="owner_only"></a>`owner_only` 403: only the verified owner may act (a claimed place's start; Pro to Max by anyone but the owner who pays).
- <a id="checkout_create_failed"></a>`checkout_create_failed` 502: Stripe refused or timed out; carries `retryable` and `flow_id`.
- <a id="not_configured"></a>`not_configured` 503: the Stripe secret key is missing; carries `env_var`, never a value. The subscription start answers it; the one-time packs keep `stripe_unavailable`. A missing Price is not this error: the line falls back to `price_data`.

## Test harness

The test-mode harness (fixture place and payer, `stripe trigger` and `stripe events resend` commands, the read SQL) is in [The Stripe catalog](stripe-catalog.md#the-test-harness). The table's own rules are pinned by `tests/database/premier_subscriptions.test.sql`.
