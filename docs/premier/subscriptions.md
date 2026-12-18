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

`consumer-premier-refill-start` (the guest app's Upgrade page) and `business-premier-start` (the Business app) both run `startRefill`. With the flag on it hands the start to `startPremierSubscription` (`_shared/premier/subscription-start.ts`; the reservation it settles is `subscription-reservation.ts`, Pro to Max `subscription-upgrade.ts`, the shared terms, answers and Checkout shape `subscription-checkout.ts`): no 365-day packs, no renew or upgrade kinds, no referral codes. `business-premier-get` no longer reads it (MESITA-7310); `consumer-premier-refill-get` still quotes the packs. One start runs in this order, and nothing is written before the checks pass:

1. **The body** `{place_id, tier, return_url, price_key?, flow_id?}`. A `price_key` other than `default` is 400 `price_key_not_default`; a referral code is refused `partner_codes_off`.
2. **The place**: `not_found`, `archived`, `unlisted`.
3. **Who may pay**: only the verified owner. Nobody owns it: 403 `claim_required` (the app starts the claim first). An editor: 403 `owner_only`. Anyone else: 403 `place_managed_by_owner`.
4. **Stripe's key**: missing, 503 `not_configured` with `env_var`.
5. **A one-time year still running** (`place_manual_premier`): 409 `premier_pack_active` ("Your current Premier year runs until … ; you can subscribe from then"), with `ends_at`.
6. **The place's active rows.** `active` or `past_due`: 409 `premier_already_active`, except Max over Pro (below). An owner's take-over open or scheduled: 409 `take_over_scheduled`. Another payer's reservation with a live Checkout: 409 `premier_already_active` with `retry_after`. The same payer pressing again for the same tier gets their open Checkout back (`resumed: true`); for the other tier, their open Checkout is closed and the start goes on. A reservation whose Checkout expired, or sessionless for two minutes with none found by `flow_id`, is deleted and the start goes on.
7. **The price**: Admin › Payments's, read strictly (503 `prices_unavailable`), charged as the stored yearly Price (`platform_stripe_prices`, [The Stripe catalog](../pricing/stripe-catalog.md)). A missing stored Price never stops the sale: the line is `price_data` at the saved amount, yearly, logged `catalog_price_missing`.
8. **The reservation, then Stripe.** A `pending_checkout` row (new `flow_id`; `funnel_flow_id` = the body's `flow_id` only when `upgrade_flow_check` answers `ok`, else null and logged `flow_refused`; `expires_at` 31 minutes out, Stripe's 30-minute minimum plus room for retries), then `POST checkout/sessions` in mode `subscription`, card only, `Idempotency-Key` = the reservation id. Metadata on the Session and on `subscription_data.metadata`: `mesita_kind=premier_subscription`, `place_id`, `payer_id`, `flow_id`, `reservation_id`, `tier`. The session id lands on the row, `checkout_started` is written on the upgrade flow when there is one, and the answer is `{ok: true, url, mode: "subscription", flow_id, expires_at}`. Checkout returns to `return_url?refill=<session>`.
9. **Stripe fails.** A 4xx (except 409): the row is deleted, 502 `checkout_create_failed`, `retryable` false (true for 429). A timeout, a 5xx or a 409: the row becomes `unknown` (still active), the payer's sessions are searched by `flow_id`, and only if none is found is the call sent again with the same key, at most twice; still nothing, 502 `checkout_create_failed`, `retryable` true, and the row stays `unknown` until the next start or the sync net settles it.

Two starts at once both pass step 6; the one-active index lets one insert through and the other answers 409 `premier_already_active`.

**Pro to Max** is unreachable while Max is retired: the start's body parser answers 400 `tier_retired` to tier 2 before any of this runs. The code stays for the day Max is sold again: the swap on an `active` Pro subscription is offered only to the verified owner who also pays it (otherwise 403 `owner_only`: Stripe can only charge the payer's card). It is refused 409 `upgrade_blocked_past_due` while `past_due` and 409 `take_over_scheduled` during a take-over. The door re-reads the subscription and records its renewal setting (`renewal_before_upgrade` metadata), then swaps the item to the yearly Max Price (`always_invoice`, `pending_if_incomplete`) and answers `{ok: true, upgraded, pending, url?}` (`url`: the invoice of a pending update). The webhook writes the new tier ([Subscription events](subscription-events.md)). There is no downgrade: Max to Pro is renewal off, then Pro once it ends.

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
