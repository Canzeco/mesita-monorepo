# The Stripe catalog and its test harness

**Every platform price is a Stripe Price, made by the server when Admin › Pricing saves it** (MESITA-6460, step 1 of the 2026-12-08 pricing plan). Nobody makes a Product or a Price by hand in the Stripe dashboard.

## The catalog

| Admin › Pricing box | price key | Stripe Product (fixed id) | Price `lookup_key` | Billing |
| --- | --- | --- | --- | --- |
| Price to add a place | `place_create_cents` | Mesita Standard (`mesita_standard`) | `mesita_standard` | one-time |
| Premier Pro | `premier_pro_cents` | Mesita Premier Pro (`mesita_premier_pro`) | `mesita_premier_pro_year` | yearly |
| Premier Max | `premier_max_cents` | Mesita Premier Max (`mesita_premier_max`) | `mesita_premier_max_year` | yearly |

Prices are US dollars, placeholders until Pato answers the currency question: no converted price is shown anywhere. The seed is US$10, US$100 and US$1,000. The public pricing page shows the same three (`apps/web-landing/src/lib/platform-prices.ts`, a twin of the seed that a test holds equal, MESITA-6470).

- **Which Stripe.** Mesita's own account, in Premier's universe: `STRIPE_MODE` (test unless Pato sets `live` and `STRIPE_ALLOW_LIVE=true`; the code never forces either). Each mode has its own Products and Prices.
- **The save** (`admin-pricing-save`, `_shared/pricing/stripe-catalog.ts`). For each price it saves, the server first ensures the Product by its fixed id (created when missing, reactivated when archived), then the Price by its `lookup_key`: an active Price already at the saved amount is reused, otherwise a new Price is created and takes the `lookup_key` over (`transfer_lookup_key`). Only then is `platform_prices` written, and the Price id stored in `platform_stripe_prices` (one row per price key and mode, with its amount). No Stripe key answers 503 `not_configured` naming the env var; Stripe refusing answers 502 `stripe_unavailable`; either way nothing is written.
- **The page.** Each price box shows the Stripe Price it charges, "Stripe (test): price_…". A box whose saved price has no Stripe Price yet says so, and its Save is enabled for the same number: saving it makes the Price. That is how the three Products and Prices are first made, in each mode.
- **The Checkout.** The add-a-place Checkout (`consumer-place-create-start`) charges the stored "Mesita Standard" Price on the place line. A partner-code discount, or a payment row opened before a price change, charges its own amount on the same Product. No Stripe key answers 503 `not_configured` (`env_var`, never a value) and opens nothing. No stored Price for the saved amount (nothing saved yet in this mode, a stored Price for another amount, or a failed read of `platform_stripe_prices`) does not stop the add: the Checkout opens at the saved amount as `price_data`, on the stored row's Product when there is one, else on an inline product named "Add {name} to Mesita", and the server logs one warning line, `[place-create] catalog_price_missing {"price_key":"place_create_cents",…}`. The paid add was live before the catalog existed, so a Price nobody has saved yet must not turn it off; saving the price in Admin › Pricing ends the warnings. The Premier Pro and Max Prices are made and stored now; Premier's Checkouts still charge their own one-time amounts while the `premier_subscriptions` flag is off. On, the subscription start ([Premier subscriptions](premier-subscriptions.md), MESITA-6462) charges these Prices, with the same fallback: no stored Price for the saved amount opens the Checkout at that amount as yearly `price_data` and logs `catalog_price_missing` with `premier_pro_cents` or `premier_max_cents`.
- **A reset keeps it.** `platform_stripe_prices` is configuration: Admin › Database's reset keeps it with `platform_prices` (an `admin_reset_preserve` row), and a live Price row never refuses the reset (MESITA-6530).
- **Metadata.** `planCheckoutMetadata` writes the plan's keys on every Checkout Session, Subscription (`subscription_data.metadata`) and, in payment mode, PaymentIntent: `mesita_kind`, `place_id` (the `place_creation_payments` row id until the place exists), `payer_id`, `flow_id`. The add checkout carries them next to its own `row_id` and `consumer_id`.

## The test harness

For the webhook handlers of plan step 2. Target: the first observed state change within 10 minutes of claiming that issue.

**The live endpoint** is `we_1UjlswRmAHRbquTxCPWcQ4Y1`, on Mesita's own account (not Connect). It sends to `webhook-stripe-platform-event`, signed with `STRIPE_PLATFORM_WEBHOOK_SECRET`, which has been set since 2026-12-06. It was proven on 2026-12-10 (MESITA-5691): a live `checkout.session.expired` (`evt_1Ul11bRmAHRbquTxv68X6whm`) was answered 200 and processed into `stripe_platform_events` with no error. An unsigned POST answers 400 `bad_signature`. The function answers 503 `not_configured` only when that secret is empty. An endpoint receives only events of its own mode, and the handler ignores events whose mode is not `PAYMENTS_STRIPE_MODE`. The endpoint's event list must hold every type in `PLATFORM_EVENT_TYPES` (`_shared/premier/platform-events.ts`); checking it in the Stripe dashboard belongs to MESITA-6475. Running the harness below in test mode also needs a test-mode endpoint and its own secret, which Pato sets. Agents never set secrets.

**The fixtures** (`supabase/supabase/seed.sql`, local resets only; on the cloud project use any test place): the place `stripe-harness-seed` (`is_test_place`) and the payer `00000000-0000-4000-8000-0000000064a0` (`stripe-harness-payer@mesita.test`).

**The Stripe CLI** runs from the operator's own machine, logged in to the test account (`stripe login`); it is not installed by an agent. Every command below is test mode.

```sh
# Is the catalog there?
stripe products retrieve mesita_standard
stripe prices list --lookup-keys mesita_standard --lookup-keys mesita_premier_pro_year --lookup-keys mesita_premier_max_year

# Each event the platform webhook will handle. --add sets metadata so the
# receiver names a row; swap <row_id> for a place_creation_payments id.
stripe trigger checkout.session.completed --add checkout_session:metadata.mesita_kind=place_create --add checkout_session:metadata.row_id=<row_id>
stripe trigger checkout.session.expired   --add checkout_session:metadata.mesita_kind=place_create --add checkout_session:metadata.row_id=<row_id>
stripe trigger customer.subscription.updated
stripe trigger customer.subscription.deleted
stripe trigger invoice.paid
stripe trigger invoice.payment_failed
stripe trigger charge.refunded
stripe trigger charge.dispute.created

# Send one event again (the replay guard must answer 200 replay).
stripe events list --limit 5
stripe events resend <evt_id>
```

**The rows to read** (Supabase SQL editor, read-only):

```sql
-- Did the event arrive, and did its work finish?
select id, type, created, received_at, processed_at
  from public.stripe_platform_events order by received_at desc limit 10;

-- The add-a-place payment the event named.
select id, status, amount_cents, plan_tier, checkout_session_id, paid_at, refunded_at, place_id
  from public.place_creation_payments order by created_at desc limit 5;

-- Premier subscriptions and the event rows that were not a clean success (MESITA-6463).
select id, place_id, status, tier, stripe_subscription_id, current_period_end, cancel_at_period_end, stripe_refund_id, updated_at
  from public.premier_subscriptions order by updated_at desc limit 5;
select id, type, error_code, error_detail, processed_at
  from public.stripe_platform_events where error_code is not null order by received_at desc limit 10;

-- What admin-premier-ops did (MESITA-6465): who, when, before and after.
select created_at, actor_user_id, place_id, detail ->> 'action' as action, detail -> 'before' as before, detail -> 'after' as after
  from public.admin_operator_events where source = 'admin-premier-ops' order by created_at desc limit 10;

-- The Stripe Price each platform price charges, per mode.
select price_key, livemode, stripe_product_id, stripe_price_id, unit_amount_cents, updated_at, updated_by
  from public.platform_stripe_prices order by price_key, livemode;
```

The subscription, invoice, refund and dispute events of a Premier subscription are handled since MESITA-6463 ([Premier subscription events](premier-subscription-events.md)). A bare `stripe trigger` makes a subscription with no `mesita_kind`, which the receiver acknowledges as 200 `ignored: not_mesita`; to move a row, open a Premier Checkout through a door with `premier_subscriptions` on, pay it with a test card, then send its events again with `stripe events resend <evt_id>`. The endpoint must subscribe to `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` and `invoice.payment_failed` as well as the Checkout, refund and dispute events (needs-human with the secret, MESITA-5691).
