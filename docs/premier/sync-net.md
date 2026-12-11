# The sync net

Webhooks get lost, so every Premier state Stripe owns is also pulled back on a timer. `cron-premier-sync` (pg_cron `sync-premier`, every 5 minutes) settles one-time purchases, frees stuck subscription reservations, re-reads subscriptions whose period end passed with no event, and deletes the Stripe customers of closed accounts. Underneath it, a time bound in SQL stops a lapsed subscription from granting a level forever. Each step goes through the same writer the webhook uses, so the cron and the webhook can never disagree.

## One-time purchases

Each run sweeps `premier_refill_purchases` rows that are open or paid and older than 2 minutes through the same settle the page and the webhook use, then recomputes levels ([One-time purchases](purchases.md)).

## Reservations

Subscription rows exist only with `premier_subscriptions` on. Each run settles, from Stripe, every reservation (`pending_checkout`, `pending_scheduled`) whose Checkout `expires_at` is more than 5 minutes past, and every `unknown` row older than 2 minutes. The session is read by its stored id, else among the payer's sessions by `flow_id`. A paid session lands as `checkout.session.completed` would; a session still open past its time is closed first; any other reservation is deleted. So a lost `checkout.session.expired` frees the place within one run. An `unknown` row whose Checkout is still open is left for its payer.

## Lapsed subscriptions

The same run re-reads lapsed rows (`cron-premier-sync/lapsed.ts`). Each `active` or `past_due` row of its Stripe mode more than 3 hours past `current_period_end` (oldest first, at most `limit`) is read from Stripe and handed to `applySubscription` as an event would be, as is each `scheduled` take-over more than 3 hours past `starts_at` (its trial end), notices included. A lost renewal lands its new period; a lost end lands `canceled` and drops the level. A 404 is logged `lapsed_gone` and left to the SQL bound below; one failure does not stop the rest. The answer counts `lapsed: { reread, gone, failed }`.

## Closed accounts

The same run finishes closed accounts (`sweepClosedPayerCustomers` in `_shared/consumers/delete-history-free.ts`). It reads the `consumer_stripe_customers` rows, in its key's mode, of guests whose `consumers.deleted_at` is set (up to 1,000, oldest first). A guest with a subscription still `pending_checkout`, `pending_scheduled`, `unknown`, `active`, `past_due` or `scheduled` keeps the customer until a later run. For every other guest the customer is deleted at Stripe, then its row, at most `limit` per run. A customer Stripe refuses to delete keeps its row and is tried again. A Premier read that fails keeps the customer too. The answer counts `customers: { deleted, kept, failed }`.

## A lost end event

`place_premier_recompute` counts an `active` or `past_due` row only while its `current_period_end` is null or under 3 days past, Stripe's webhook retry window. A renewal moves the period on when Stripe opens the invoice, even one that fails, so a paid or retrying year is never cut. A tier override does not keep a lapsed row alive; a one-time year does. The cron re-read fixes the row hours after the period end; the bound is the last net. Stripe dunning left on "mark unpaid" escapes it, since that period has moved on ([A failed renewal](failed-renewal.md)).

Pinned by `cron-premier-sync/lapsed.test.ts`, `_shared/consumers/closed-payer-customer.test.ts`, `_shared/premier/subscription-events.test.ts` (the cron frees a place whose end was lost) and `tests/database/premier_tier_time_bound.test.sql` (4 days past grants nothing, override included; 1 day past or no period still grants; a one-time year still counts; the sweep drops a lapsed place).
