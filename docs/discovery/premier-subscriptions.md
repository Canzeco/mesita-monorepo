# Premier subscriptions

How [Premier](premier.md) becomes a yearly Stripe subscription (pricing plan step 2, 2026-12-08). **What runs today:** the table, its one reader and the level (MESITA-6461, MESITA-6464), the checkout doors (MESITA-6462) and the webhook handlers with their cron net (MESITA-6463), all **behind the `premier_subscriptions` flag, which is off**. Off, the doors keep selling the one-time years of [Premier purchases](premier-purchases.md) and no row is written, so every place reads `premier_active` false and its level still comes from those one-time years. The handlers also wait on Mesita's webhook signing secret (MESITA-5691, needs Pato): until it is set, `webhook-stripe-platform-event` answers 503 `not_configured` to every delivery and the cron net is the only settler. The operator Edge Function `admin-premier-ops` lands in its own issue (C10), and rewrites this page.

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

Indexes: `premier_subscriptions_one_active` (one active row per place), `premier_subscriptions_one_pending_scheduled` (one `pending_scheduled` per place), and (`status`, `current_period_end`) for the daily renewal and settle crons. The one writer is `_shared/premier/premier-subscriptions.ts` (ONE WRITER guard, `write-surface.test.ts`): the doors, the webhook handlers and the cron net write through it, and `admin-premier-ops` will.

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

`places.premier_tier` keeps one writer, `place_premier_recompute(place_id)` (MESITA-6464). It takes the higher of the running one-time year (`premier_manual_tier`, [Premier purchases](premier-purchases.md)) and the tier of the place's row in status `active` or `past_due`. Both sources are read until the last one-time year expires; then the pack queue is removed (C21).

- **Not `premier_active`.** That reader also counts `pending_checkout` and `unknown`, so a second Checkout is refused while one is open; an unpaid reservation grants no level. `pending_scheduled` and `scheduled` grant none either.
- **`past_due` keeps the level** while Stripe retries. `canceled` and `refunded_duplicate` drop it at the next recompute.
- **When.** The webhook handlers never write the level: every transition of a row (`premier_subscription_sync`, `premier_subscription_mark_duplicate`) calls `place_premier_recompute` for its place in the same transaction. `place_premiers_recompute_due()` (pg_cron `recompute-premier`, every 5 min) also sweeps every place with a live row, so a missed event reaches the place within one run, and every place with a level, so an ended row drops it.
- Premier only re-orders places that already pass the discovery quality floors ([Premier](premier.md#what-it-buys)); the multipliers are unchanged.

Pinned by `tests/database/premier_tier_subscriptions.test.sql`: pack + subscription gives the higher tier, a reservation grants nothing, `past_due` keeps the tier, `canceled` drops it, and the sweep reaches a subscription-only place.

## Stripe event → transition

Mesita's own account sends its events to `webhook-stripe-platform-event`; `_shared/premier/platform-events.ts` passes every event of `mesita_kind` `premier_subscription` to `_shared/premier/subscription-events.ts`, behind the `stripe_platform_events` replay guard (the event id is inserted before the work: a finished one is a replay, 200; one being worked on now is 409 `replay_in_progress`, and Stripe comes back).

**One rule for every event: the payload only names the subscription.** The handler reads the subscription back from Stripe and hands its whole state to one SQL function, `premier_subscription_sync(row_id, state)`, which locks the row `FOR UPDATE`, rewrites status, tier, period and renewal, and recomputes the place's level in the same transaction (supabase-js has no multi-statement transactions). So events in any order, delivered any number of times, land the same row. The row is found by `stripe_subscription_id`, else by the `reservation_id` the Checkout wrote in the subscription's metadata. Our reservation row decides place and payer; the metadata only cross-checks.

| Event | Transition |
|---|---|
| `checkout.session.completed` | the session is read back; `pending_checkout` / `unknown` → `active` (`pending_scheduled` → `scheduled`); a second live row for the place → refunded in full, `refunded_duplicate` |
| `checkout.session.expired` | the reservation row is deleted, while it still names that session |
| `customer.subscription.updated` | tier, period and `cancel_at_period_end` rewritten; Stripe `past_due` → `past_due`; `trialing` is `scheduled`; `scheduled` → `active` retires the payer's live row first |
| `customer.subscription.deleted` | → `canceled`, the level drops |
| `invoice.paid` | the subscription read through `invoice.parent.subscription_details`: the period moves on, `past_due` → `active` |
| `invoice.payment_failed` | the same read: Stripe's `past_due` → `past_due`, the tier kept through Stripe's retries |
| `charge.refunded` | a refund reaching the Premier line ends the subscription now (`canceled`, the level drops, Stripe's subscription is cancelled); a smaller refund (the US$10 of a combined add invoice) changes nothing |
| `charge.dispute.created` | any dispute ends it now, as a full refund does |

Stripe's statuses, mapped: `active` → `active`; `trialing` → `scheduled`; `past_due` and `unpaid` → `past_due` (Stripe dunning is set to cancel after the last retry, so `unpaid` should not happen); `canceled` and `incomplete_expired` → `canceled`; `incomplete` changes no status. The tier is read from the subscription's item: the catalog Product (`mesita_premier_pro` 1, `mesita_premier_max` 2) or the Price's `lookup_key`; a line made inline (no catalog Price yet) falls back to the Checkout's `tier` metadata. The period is the item's `current_period_end` (this account's API version keeps it on the item).

- **Terminal rows never revive.** `canceled` and `refunded_duplicate` stay as they are, whatever Stripe sends later.
- **A charge carries no metadata.** On this account's API version neither `charge.invoice` nor `invoice.subscription` exists: the charge's PaymentIntent → `GET invoice_payments` (by `payment[payment_intent]`) → the invoice → `invoice.parent.subscription_details.subscription`. Only a charge that no other ledger here knows (a place add, a one-time Premier year) is looked up this way, and only when it carries no `mesita_kind` or `premier_subscription`.
- **Duplicate payment.** A paid Checkout for a place whose other row is already `active` or `past_due` (its reservation was released while its payer paid) is refunded in full (`refunds.create`, `Idempotency-Key` = the event id), its Stripe subscription is cancelled so it never renews, and only then is the row written `refunded_duplicate` with `stripe_refund_id`, in one call (`premier_subscription_mark_duplicate`; a row already deleted is written back under the reservation's id). A failure answers 5xx, and Stripe's retry with the same key returns the same refund.
- **A reservation in the way.** A paid Checkout whose reservation row was released is written back under the same id from its metadata. If another payer's reservation took the place meanwhile, that reservation is deleted and its Checkout closed (if it is paid anyway, it is a duplicate, refunded).
- **The owner's take-over.** When an owner's `scheduled` (or `pending_scheduled`) subscription goes live, the same transaction first sets the payer's live row `canceled`, so event order cannot trip the one-active index. A first charge that fails leaves it `past_due` with the tier, like any renewal.
- **Pro to Max.** When Stripe confirms the swap (the item now reads Max), the handler sends a second update, `cancel_at_period_end: false`, because a pending update cannot carry it, and rewrites the row from Stripe's answer.
- **A refund or a dispute ends the subscription and drops the tier at once.** The row is written `canceled` first, then the Stripe subscription is cancelled (a failure answers 5xx; the row stays `canceled`). Neither hides or removes the place.
- **Claim revoked.** Renewal control returns to the payer. No row changes: control is read from the place's live owner seat when the renewal toggle is shown (C18, step 5); until those surfaces ship there is no toggle.
- **The payer closes their account.** Before the tombstone, `consumer-account-delete` turns renewal off on every subscription the guest pays (`active`, `past_due`, `scheduled`): Stripe's `cancel_at_period_end` first, then the row. The paid year runs to its end and the place keeps its tier until then. A Stripe that cannot be reached refuses the close (503 `stripe_unavailable`), as Mesita One's cancel does.

**The webhook contract.** 400 for a bad or stale signature; a non-2xx only for a transient failure (the database or Stripe unreachable), so Stripe retries; 200 for a replay or a permanent mismatch. A 200 that is not a clean success stores `error_code` and `error_detail` (the ids involved as JSON, never an email or card data) on the event's `stripe_platform_events` row:

- `metadata_mismatch`: the metadata names another place or payer than our row; nothing written; both ids recorded.
- `unknown_row`: no row by subscription id or reservation id, and nothing to write back.
- `subscription_mismatch`: the row already holds another `sub_…`.
- `refunded_duplicate`: a duplicate payment was refunded (above).

### The cron net

`cron-premier-sync` (pg_cron `sync-premier`, every 5 minutes) stays the net under the webhook. Each run settles, from Stripe, every reservation (`pending_checkout`, `pending_scheduled`) whose Checkout `expires_at` is more than 5 minutes past, and every `unknown` row older than 2 minutes: the session is read (by its stored id, else among the payer's sessions by `flow_id`); a paid session lands as `checkout.session.completed` would; a session still open past its time is closed first; any other is deleted. A lost `checkout.session.expired` frees the place within one run. An `unknown` row whose Checkout is still open is left for its payer.

Pinned by `_shared/premier/subscription-events.test.ts` (signed fake events through the real door with a test secret: a replay writes once, parallel deliveries answer 409 once and run once, events in any order land the same row, a duplicate is refunded once, a dispute drops the tier, a US$10 refund keeps it and a full refund ends it, the cron frees a place whose expiry event was lost) and `tests/database/premier_subscription_webhook.test.sql` (the SQL transition).

## Error codes

In the repo's EF error-body shape. `resync` (`admin-premier-ops`, C10) is the fix line of every webhook error code above.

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
