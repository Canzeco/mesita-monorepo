# Premier subscriptions

With `premier_subscriptions` on, Premier is a yearly Stripe subscription, one per place, on Mesita's own Stripe account, instead of one-time years. Only the place's verified owner may start one; the person whose card pays is the **payer**, and paying never grants control of the place. Stripe owns the period; Mesita mirrors each subscription in one row of `premier_subscriptions` and derives the place's level from it. **Behind the flag, off in production**: off, the doors sell [one-time years](purchases.md), no row is written, and every place's level comes from those years. Built and dark: the table and its reader, the doors, the webhook handlers and their [sync net](sync-net.md), the [claim-gated upgrade](upgrade-via-claim.md), what is left of the [take-over](take-over.md) and the [failure notices](failed-renewal.md). The renewal toggles, the reminder, the views, the Customer Portal and the operator tools are deleted (MESITA-7310); the rest goes with MESITA-7304.

## The design

- **The payer is a signed-in user, not the place.** `payer_id` is the guest who pays; only a verified claim grants control.
- **Stripe owns the period.** A row mirrors one Stripe subscription (`current_period_end`, `cancel_at_period_end`); Mesita stores no days and queues nothing.
- **One active row per place is a database rule**: a unique index refuses a second start for the same place before any Stripe call.

## The row

`public.premier_subscriptions` is EF-only (RLS on, no policy, nothing granted to `anon` or `authenticated`).

| Column | Meaning |
|---|---|
| `place_id` | the place; `on delete restrict` |
| `payer_id` | the guest who pays; history, so closing the account is a soft close (`HISTORY` in `delete-history-free.ts`) |
| `tier` | 1 Premier, 2 the retired Max |
| `status` | the table below |
| `stripe_subscription_id`, `stripe_checkout_session_id` | Stripe's ids, each unique |
| `flow_id` | the reservation's own id for Stripe (Checkout metadata, and the search by flow after a timeout) |
| `funnel_flow_id` | the upgrade flow this reservation belongs to, kept only when it is the payer's own on this place ([Upgrade through the claim](upgrade-via-claim.md)) |
| `expires_at` | a reservation's Checkout expiry |
| `starts_at`, `current_period_end` | the paid period |
| `cancel_at_period_end` | renewal off |
| `livemode` | the Stripe mode of the row's session and subscription |
| `stripe_refund_id` | the refund of a duplicate payment |
| `tier_override`, `tier_override_until` | an operator's tier for a live row, until the date (its admin door is deleted, MESITA-7310); both set or both null |

Indexes: `premier_subscriptions_one_active` (one active row per place), `premier_subscriptions_one_pending_scheduled` (one `pending_scheduled` per place), and (`status`, `current_period_end`) for the daily crons. The only writer is `_shared/premier/premier-subscriptions.ts` (a ONE WRITER guard in `write-surface.test.ts`): the doors, the webhook handlers, the crons and `admin-premier-ops` all write through it.

## Statuses

| Status | Kind | Active | Meaning |
|---|---|---|---|
| `pending_checkout` | reservation | yes | a Checkout is open for this place (31 minutes) |
| `pending_scheduled` | reservation | no | an owner's [take-over](take-over.md) Checkout is open; its own one-per-place index |
| `unknown` | reservation | yes | the Stripe call timed out; counted as active until reconciled |
| `active` | live | yes | paid and running |
| `past_due` | live | yes | a renewal failed; the tier holds through Stripe's retries |
| `scheduled` | future | no | the owner's take-over subscription, starting at the payer's period end (Stripe `trialing`) |
| `canceled` | terminal | no | ended |
| `refunded_duplicate` | terminal | no | a second payment for an already active place, refunded in full |

**`premier_active(place_id)`** is true while the place has a row in one of the four active statuses. It is the only reader of "is Premier on" for selling: it blocks a second Checkout. Service-role only.

## The doors

No door starts a subscription any more. `consumer-premier-refill-start` and `business-premier-start` used to hand the start to `startPremierSubscription` with the flag on (a `pending_checkout` reservation, then a Checkout in mode `subscription`, and Pro to Max for the owner who paid); that code is deleted (MESITA-7311), and both sell only [one-time years](purchases.md). What a row can still receive is the webhook ([Subscription events](subscription-events.md)) and [the sync net](sync-net.md).

The add-a-place checkout sells no Premier (MESITA-7219); a subscription opened with an old add is adopted here once its place exists ([Premier at add](at-add.md)).

## The level

`places.premier_tier` keeps one writer, `place_premier_recompute(place_id)`. It takes the higher of the running one-time year (`premier_manual_tier`) and the tier of the place's row in status `active` or `past_due` and under 3 days past its `current_period_end` ([why](sync-net.md#a-lost-end-event)): that row's `tier_override` while `tier_override_until` is in the future, else its own tier.

- **Not `premier_active`.** That reader also counts `pending_checkout` and `unknown`; an unpaid reservation grants no level. `pending_scheduled` and `scheduled` grant none either.
- **`past_due` keeps the level** while Stripe retries. `canceled` and `refunded_duplicate` drop it at once.
- **When.** Every row transition (`premier_subscription_sync`, `premier_subscription_mark_duplicate`) calls `place_premier_recompute` in the same transaction. `place_premiers_recompute_due()` (pg_cron `recompute-premier`, every 5 minutes) also sweeps every place with a live row and every place with a level, so a missed event or an ended row lands within one run.

Pinned by `tests/database/premier_tier_subscriptions.test.sql` and `premier_tier_time_bound.test.sql`; the table's rules by `tests/database/premier_subscriptions.test.sql`.

## Error codes

In the repo's EF error-body shape.

- <a id="premier_already_active"></a>`premier_already_active` 409: the place has an active row; someone may be completing payment.
- <a id="premier_pack_active"></a>`premier_pack_active` 409: a one-time year still runs; subscribe from its end.
- <a id="place_managed_by_owner"></a>`place_managed_by_owner` 403: someone else owns the place; nothing to buy, and renewal can only be turned off by its payer.
- <a id="not_payer"></a>`not_payer` 403: an owner turning a guest-paid renewal back on.
- <a id="claim_required"></a>`claim_required` 403: nobody owns the place; the claim comes first.
- <a id="upgrade_blocked_past_due"></a>`upgrade_blocked_past_due` 409: Pro to Max while `past_due`.
- <a id="take_over_scheduled"></a>`take_over_scheduled` 409: a new subscription, Pro to Max, or renewal on during an owner's take-over; it would bill the take-over's year.
- <a id="price_key_not_default"></a>`price_key_not_default` 400: a price key other than `default`.
- <a id="owner_only"></a>`owner_only` 403: only the verified owner may act (an editor's start; Pro to Max by anyone but the owner who pays).
- <a id="checkout_create_failed"></a>`checkout_create_failed` 502: Stripe refused or timed out; carries `retryable` and `flow_id`.
- <a id="not_configured"></a>`not_configured` 503: the Stripe secret key is missing; carries `env_var`, never a value. The one-time packs answer `stripe_unavailable` instead.

The test-mode harness (fixture place and payer, `stripe trigger` and `stripe events resend`, the read SQL) is in [The Stripe catalog](../pricing/stripe-catalog.md#the-test-harness).

## Other invoices keep being collected

Stripe's cancel (`DELETE subscriptions/{id}`) stops automatic collection of **every** finalized invoice of the customer, not just that subscription's. One user is one Stripe customer across places, so cancelling Premier on place A would stop the retries of place B's failing renewal. So every Premier cancel (a refund, a dispute, a duplicate, an add-a-place refund, an account close) is followed by `resumeOtherCollection` (`_shared/premier/keep-collection.ts`): each open invoice of that customer whose subscription is another one still `active`, `past_due` or `trialing`, with `auto_advance` off, gets `auto_advance=true`; nothing else. A failure is logged `collection_resume_failed` and never undoes the cancel; the webhook answers 5xx and Stripe redelivers. Nothing in Mesita turns `auto_advance` off on purpose.
