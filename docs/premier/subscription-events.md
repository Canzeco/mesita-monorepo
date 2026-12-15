# Subscription events

Stripe tells Mesita what happened to a [Premier subscription](subscriptions.md) through webhook events on Mesita's own account, and each event rewrites that subscription's row. The rule that makes this safe: an event only *names* the subscription; the handler reads its whole state back from Stripe and writes it in one SQL call, so events in any order, delivered any number of times, land the same row. **Behind the `premier_subscriptions` flag, off in production**: no subscription row exists yet. While the webhook's signing secret is empty it answers 503 `not_configured` to every delivery, and [the sync net](sync-net.md) is the only settler.

## The receiver

Mesita's own account sends its events to `webhook-stripe-platform-event`. `_shared/premier/platform-events.ts` passes every event of `mesita_kind` `premier_subscription` to `_shared/premier/subscription-events.ts`, behind the `stripe_platform_events` replay guard: the event id is inserted before the work; a finished one is a replay (200); one being worked on now is 409 `replay_in_progress`, and Stripe comes back. The same receiver also settles [one-time purchases](purchases.md) and paid adds ([Premier at add](at-add.md)).

**The code.** `_shared/premier/platform-events.ts` is the door, the dispatch and the replay guard; beside it, `platform-event-deps.ts` (the receiver's deps), `platform-event-target.ts` (the row an event names), `platform-charge-events.ts` (refunds, disputes, the partner's commission) and `platform-fee-events.ts` (the voucher fee events). `subscription-events.ts` holds the Premier events, the cron net (`settleDueReservations`) and `turnOffPayerRenewals`; `subscription-apply.ts` rewrites one subscription (`applySubscription`, the duplicate refund); `subscription-endings.ts` ends one on a refund or a dispute; `subscription-state.ts` reads Stripe's shapes (`stateOf`).

**One writer.** The handler hands the subscription's state to `premier_subscription_sync(row_id, state)`, which locks the row `FOR UPDATE`, rewrites status, tier, period and renewal, and recomputes the place's level in the same transaction (supabase-js has no multi-statement transactions, so it is one SQL function). The row is found by `stripe_subscription_id`, else by the `reservation_id` the Checkout wrote in the subscription's metadata. Our reservation row decides place and payer; the metadata only cross-checks.

## Event → transition

| Event | Transition |
|---|---|
| `checkout.session.completed` | the session is read back; `pending_checkout` / `unknown` → `active`, `pending_scheduled` → `scheduled`; a second live row for the place → refunded in full, `refunded_duplicate` |
| `checkout.session.expired` | the reservation row is deleted, while it still names that session |
| `customer.subscription.updated` | tier, period and `cancel_at_period_end` rewritten; Stripe `past_due` → `past_due`; `trialing` is `scheduled`; `scheduled` → `active` retires the payer's row first |
| `customer.subscription.deleted` | → `canceled`, the level drops; after failed retries the payer and owner are told ([A failed renewal](failed-renewal.md)) |
| `invoice.paid` | the subscription read through `invoice.parent.subscription_details`: the period moves on, `past_due` → `active` |
| `invoice.payment_failed` | the same read: `past_due`, the tier kept through Stripe's retries; told once per invoice |
| `charge.refunded` | a refund reaching the Premier line ends the subscription now; a smaller refund (the place's part of a combined add invoice) changes nothing |
| `charge.dispute.created` | any dispute ends it now, as a full refund does |
| either, on the Pro to Max proration invoice (`billing_reason` `subscription_update`) | recorded only (`upgrade_refund_kept`, `upgrade_dispute_kept`); the paid Pro year is never ended |

**Stripe's statuses, mapped**: `active` → `active`; `trialing` → `scheduled`; `past_due` and `unpaid` → `past_due`; `canceled` and `incomplete_expired` → `canceled`; `incomplete` changes nothing. The tier comes from the subscription's item: the catalog Product (`mesita_premier_pro` 1, `mesita_premier_max` 2) or the Price's `lookup_key`; an inline line falls back to the Checkout's `tier` metadata. The period is the item's `current_period_end` (this account's API version keeps it on the item).

## Rules

- **Terminal rows never revive.** `canceled` and `refunded_duplicate` stay as they are, whatever Stripe sends later.
- **A charge carries no metadata.** On this API version neither `charge.invoice` nor `invoice.subscription` exists, so a charge is traced: PaymentIntent → `GET invoice_payments` (by `payment[payment_intent]`) → the invoice → `invoice.parent.subscription_details.subscription`. Only a charge no other ledger here knows is looked up this way.
- **Duplicate payment.** A paid Checkout for a place whose other row is already `active` or `past_due` (its reservation was released while its payer paid) is refunded in full (`refunds.create`, `Idempotency-Key` = the event id), its Stripe subscription cancelled so it never renews, and only then written `refunded_duplicate` with `stripe_refund_id`, in one call (`premier_subscription_mark_duplicate`). A failure answers 5xx; Stripe's retry with the same key returns the same refund.
- **A reservation in the way.** A paid Checkout whose reservation was released is written back under the same id from its metadata. If another payer's reservation took the place meanwhile, that one is deleted and its Checkout closed (paid anyway, it is a duplicate, refunded).
- **The take-over** ([Take over billing](take-over.md)). Its paid Checkout lands `pending_scheduled` → `scheduled`; the Checkout names the payer's row (`take_over_of`), whose renewal is then made sure to be off at Stripe (a failure answers 5xx), so no year bills twice. When the owner's subscription goes live, the place's other live rows still renewing are cancelled at Stripe first (a failure answers 5xx and the event comes again), then the same transaction sets the payer's live row `canceled`, so event order never trips the one-active index.
- **Pro to Max.** Unreachable while Max is retired: every start parses the tier through `parseRefillStart`, which answers 400 `tier_retired` for tier 2, so no door swaps a subscription to Max. The handler keeps the path for the day Max is sold again (`SOLD_TIERS` in `_shared/premier/premier-purchase.ts`): when Stripe confirms the swap (the item reads Max) and the subscription no longer renews, the handler turns renewal back on with a second update (`cancel_at_period_end: false`; a pending update cannot carry it). It does so only when `renewal_before_upgrade` is `on` and the place holds no take-over; otherwise it logs `max_renewal_kept_off`. A payer who turned renewal off is never charged a Max year they declined. The swap (`upgradeToMax` in `_shared/premier/subscription-checkout.ts`) carries `Idempotency-Key` `premier-upgrade-<row>-<cents>-<line>`, so a retry after a Price is stored is a new request; the second update carries `premier-max-renew-<subscription>-<event>`.
- **A refund or a dispute ends the subscription and drops the tier at once.** The row is written `canceled` first, then the Stripe subscription is cancelled and the customer's other invoices are collected again ([why](renewal-control.md#other-invoices-keep-being-collected)). Neither hides the place. The Pro to Max charge is the exception (above); an operator decides the tier there (`set_tier_override`, [Operator actions](operator-actions.md)).
- **Claim revoked.** No row changes: control is read from the place's live owner seat whenever a toggle is pressed or a view is read ([Renewal control](renewal-control.md)).
- **The payer closes their account.** Before the tombstone, `consumer-account-delete` turns renewal off on every subscription the guest pays (`active`, `past_due`, `scheduled`): at Stripe (`cancel_at_period_end`, `renewal_before_upgrade` `off`) first, then the row. The paid year runs to its end. An unreachable Stripe refuses the close (503 `stripe_unavailable`). The guest's Stripe customer is kept while any subscription of theirs is live or pending, because deleting a customer cancels its subscriptions at once; [the sync net](sync-net.md#closed-accounts) deletes it later.

## The webhook contract

400 for a bad or stale signature; a non-2xx only for a transient failure (the database or Stripe unreachable), so Stripe retries; 200 for a replay or a permanent mismatch. A 200 that is not a clean success stores `error_code` and `error_detail` (the ids involved as JSON, never an email or card data) on the event's `stripe_platform_events` row. The fix for each is the same: correct what the code names, then **resync the row** named in `error_detail` (`admin-premier-ops` `resync`, [Operator actions](operator-actions.md)). Admin › Payments › Add and upgrade funnels lists the last 30 days of them with a Resync row button ([Upgrade through the claim › In Admin](upgrade-via-claim.md#in-admin)).

- `metadata_mismatch`: the metadata names another place or payer than our row; nothing written; both ids recorded.
- `unknown_row`: no row by subscription id or reservation id, and nothing to write back.
- `subscription_mismatch`: the row already holds another `sub_…`.
- `refunded_duplicate`: a duplicate payment was refunded.
- `upgrade_refund_kept` · `upgrade_dispute_kept`: the Pro to Max charge was refunded or disputed; the subscription and tier are unchanged.

Pinned by `_shared/premier/subscription-events.test.ts` (signed fake events through the real door: replays and parallel deliveries write once, any event order lands the same row, duplicates refunded once, dispute and full refund end it, a partial refund keeps it, Pro to Max renewal rules, take-over ordering) and `tests/database/premier_subscription_webhook.test.sql`.
