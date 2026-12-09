# Premier subscription events

How Stripe's events on Mesita's own account drive a [Premier subscription](premier-subscriptions.md) row (MESITA-6463, pricing plan step 2, part 3 of 5). Behind the `premier_subscriptions` flag (off), and until Mesita's signing secret is set (MESITA-5691, needs Pato) the webhook answers 503 `not_configured` to every delivery, so the cron net below is the only settler. The rows, statuses and doors are [Premier subscriptions](premier-subscriptions.md); the harness is [The Stripe catalog](stripe-catalog.md#the-test-harness).

## Event → transition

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
- **The payer closes their account.** Before the tombstone, `consumer-account-delete` turns renewal off on every subscription the guest pays (`active`, `past_due`, `scheduled`): Stripe's `cancel_at_period_end` first, then the row. The paid year runs to its end and the place keeps its tier until then. A Stripe that cannot be reached refuses the close (503 `stripe_unavailable`), as Mesita One's cancel does. The close then keeps the guest's Stripe customer, with its `consumer_stripe_customers` row, while any subscription of theirs in that mode is `pending_checkout`, `pending_scheduled`, `unknown`, `active`, `past_due` or `scheduled` (MESITA-6477): deleting a Stripe customer cancels its subscriptions at once, which would end the paid year the day the account closes, with no refund. A Premier read that fails keeps the customer too. The cron net deletes it once the subscription is over (below).

## The webhook contract

400 for a bad or stale signature; a non-2xx only for a transient failure (the database or Stripe unreachable), so Stripe retries; 200 for a replay or a permanent mismatch. A 200 that is not a clean success stores `error_code` and `error_detail` (the ids involved as JSON, never an email or card data) on the event's `stripe_platform_events` row. The fix line of each is the same: **resync the row** named in `error_detail` (Admin › Pricing › Premier subscriptions, `admin-premier-ops` `resync`, [Premier operator actions](premier-operator-actions.md)), after correcting what the code names. Admin › Pricing › **Add and upgrade funnels** lists the last 30 days of them with a Resync row button ([Upgrade through the claim › In Admin](premier-upgrade-via-claim.md#in-admin)):

- `metadata_mismatch`: the metadata names another place or payer than our row; nothing written; both ids recorded.
- `unknown_row`: no row by subscription id or reservation id, and nothing to write back.
- `subscription_mismatch`: the row already holds another `sub_…`.
- `refunded_duplicate`: a duplicate payment was refunded (above).

## The cron net

`cron-premier-sync` (pg_cron `sync-premier`, every 5 minutes) stays the net under the webhook. Each run settles, from Stripe, every reservation (`pending_checkout`, `pending_scheduled`) whose Checkout `expires_at` is more than 5 minutes past, and every `unknown` row older than 2 minutes: the session is read (by its stored id, else among the payer's sessions by `flow_id`); a paid session lands as `checkout.session.completed` would; a session still open past its time is closed first; any other is deleted. A lost `checkout.session.expired` frees the place within one run. An `unknown` row whose Checkout is still open is left for its payer.

The same run finishes closed accounts (MESITA-6477, `sweepClosedPayerCustomers` in `_shared/consumers/delete-history-free.ts`): it reads the `consumer_stripe_customers` rows, in its key's mode, of guests whose `consumers.deleted_at` is set (up to 1,000, oldest first). A guest with a subscription still in one of the statuses above keeps the customer until the next run; for every other, the customer is deleted at Stripe, then its row, at most `limit` per run. A customer Stripe refuses to delete keeps its row and is tried again next run. A subscription whose end event never arrives keeps its customer until its row is synced; it does not renew, since the close turned renewal off. The answer counts them as `customers: { deleted, kept, failed }`.

Pinned by `_shared/premier/subscription-events.test.ts` (signed fake events through the real door with a test secret: a replay writes once, parallel deliveries answer 409 once and run once, events in any order land the same row, a duplicate is refunded once, a dispute drops the tier, a US$10 refund keeps it and a full refund ends it, the cron frees a place whose expiry event was lost), `_shared/consumers/closed-payer-customer.test.ts` (a close keeps the customer of a live subscription, the sweep deletes it once the subscription ends) and `tests/database/premier_subscription_webhook.test.sql` (the SQL transition).

