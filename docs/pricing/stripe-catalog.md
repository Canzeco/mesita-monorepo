# The Stripe catalog and its test harness

Every platform price (adding a place, Premier, and the retired Max) is a Stripe Price on Mesita's own Stripe account, made by the server when Admin › Pricing saves it. Nobody makes a Product or a Price by hand in the Stripe dashboard. The checkouts charge the stored Price, and fall back to an inline price at the saved amount when none is stored, so a missing Price never stops a sale. This file also holds the operator's harness for testing the platform webhook in Stripe's test mode.

## The catalog

| Admin › Pricing box | Price key | Stripe Product (fixed id) | Price `lookup_key` | Billing |
| --- | --- | --- | --- | --- |
| Price to add a place | `place_create_cents` | Mesita Standard (`mesita_standard`) | `mesita_standard` | one time |
| Premier · US$ a year | `premier_pro_cents` | Mesita Premier Pro (`mesita_premier_pro`) | `mesita_premier_pro_year` | yearly Price; Premier is sold one time |

Production holds US$20 to add a place (`place_create_cents` = 2000) and US$200 for a year of Premier (`premier_pro_cents` = 20000), which is also `PLATFORM_PRICE_SEED`. Premier is one plan, bought with a one-time Checkout that never renews; the yearly Price is still made on save, but nothing charges it since the subscription path was removed (MESITA-7304).

**Historic keys.** Max is gone: no door sells it (`SOLD_TIERS = [1]`, a start for tier 2 answers `tier_retired`). The code still carries `premier_max_cents` (seed US$1,000), its Product `mesita_premier_max` and `lookup_key` `mesita_premier_max_year` in `STRIPE_CATALOG`, Admin › Pricing has no box for it and refuses a save that names it (400 `plan_retired`), and subscription events still map the Product to tier 2, for places that hold Max days. The names `premier_pro_cents` and "Mesita Premier Pro" are Premier's.

The amounts are live settings in the one row `platform_prices`, one US-dollar price each for every country. The seed and fallback is `PLATFORM_PRICE_SEED` (`_shared/pricing/platform-prices.ts`); the public pricing page holds a twin that a test keeps equal ([Plans and prices](plans-and-prices-page.md)). A door that only shows a price reads the row and falls back to the seed one number at a time; a door that charges reads it strictly and answers a retryable 503 `prices_unavailable` when it cannot, so nobody pays a stale seed.

**Which Stripe.** Mesita's own account, in Premier's universe: `STRIPE_MODE` (test unless it is `live` and `STRIPE_ALLOW_LIVE=true`, [Charging a guest](../stripe-connect/charging.md)). Each mode has its own Products and Prices.

## The save

`admin-pricing-save` (`_shared/pricing/pricing-admin.ts`, `_shared/pricing/stripe-catalog.ts`). For each price it saves:

1. Ensure the Product by its fixed id: created when missing, reactivated when archived.
2. Ensure the Price by its `lookup_key`: an active Price already at the saved amount is reused; otherwise a new Price is created and takes the `lookup_key` over (`transfer_lookup_key`).
3. Only then write `platform_prices`, and store the Price id in `platform_stripe_prices` (one row per price key and mode, with its amount).

No Stripe key answers 503 `not_configured` naming the env var (never its value); Stripe refusing answers 502 `stripe_unavailable`. Either way nothing is written. The fee is not on the page and cannot be saved (`fee_locked`, [Mesita's fee](mesitas-fee.md)); the Vouchers card names it.

**The page.** A box whose saved amount has no Stripe Price yet says so, and its Save is enabled for the same number: saving it makes the Price. That is how the three Products and Prices are first made in each mode. The page's admin side is in [Admins](../admins/configurations.md).

**A reset keeps it.** `platform_stripe_prices` is configuration: Admin › Database's reset keeps it with `platform_prices` (an `admin_reset_preserve` row).

## The checkouts

- **Add a place** (`consumer-place-create-start`) charges the stored "Mesita Standard" Price only on a plain Checkout; [the page guests see](#the-add-a-place-page) charges the same amount inline. A referral-code discount, or a payment row opened before a price change, charges its own amount on the same Product. No Stripe key answers 503 `not_configured` and opens nothing.
- **No stored Price** for the saved amount (nothing saved yet in this mode, a stored Price for another amount, or a failed read of `platform_stripe_prices`) does not stop the add. The Checkout opens at the saved amount as `price_data`, on the stored row's Product when there is one, else on an inline product named "Add {name} to Mesita", and the server logs one line, `[place-create] catalog_price_missing {"price_key":"place_create_cents",…}`. Saving the price in Admin › Pricing ends the warnings. Either way the session names the place beside the Product, which keeps the line's title (MESITA-7463): "Adding {name} to Mesita." by the pay button (`custom_text.submit.message`) and "Add {name} to Mesita" as the payment's description, on the receipt and in Stripe.
- **Premier.** The live Checkout is one time: a year of Premier at the saved `premier_pro_cents`, on an inline `product_data` line, never the yearly Price, which nothing charges ([Premier subscriptions](../premier/subscriptions.md)).
- **Metadata.** `planCheckoutMetadata` writes the plan's keys on every Checkout Session, Subscription (`subscription_data.metadata`) and, in payment mode, PaymentIntent: `mesita_kind`, `place_id` (the `place_creation_payments` row id until the place exists), `payer_id`, `flow_id`. The add-a-place Checkout carries them next to its own `row_id` and `consumer_id`.

## The add-a-place page

What Stripe's page shows for an add (Pato, MESITA-7534: "better checkout, like more description"), written by `withCheckoutLook` in `_shared/places/place-create-session.ts` from the Google read that let the add through. Both doors send it.

- **The line**: "Add {name} to Mesita", the place's own photo, then, in this order because Stripe folds the text after two rows: what it gets (a full page, **visible to everyone**, with photos, hours, reviews and prices, in about 2 minutes; Pato, MESITA-7541: "mention there that visible to everyone"), that Mesita users find it when they choose where to go and the owner can claim and manage it in Mesita Business, "One payment, no subscription.", its kind and address, and the photo's author, whom Google asks to name. With no photo the line wears Mesita's icon. The line is always an inline `price_data` at the row's amount, because a catalog Price cannot carry these words.
- **By the pay button**: the place is on Mesita, visible to everyone, in about 2 minutes, and the receipt goes to their email.
- **The language** is the site's (the anonymous start's `language`, `en` or `es`); with none, Stripe follows the browser and the words are English.
- **The brand**: the name Mesita, the pink icon (`mesita.ai/guest/mesita-icon.png`), a black button, Inter (`branding_settings`).
- **Metadata**, on the session, the payment and the product: `place_name`, `place_address`, `place_category`, `place_country`, `language` and `source` (`guest_web` or `signed_in`), beside the keys above.
- **Pesos.** The session charges US dollars; Stripe offers a payer in Mexico pesos at its own rate (Adaptive Pricing) and still reports the session in dollars, so it settles the same.

Looks never stop a payment: when Stripe refuses the dressed body (400), the plain Checkout opens at the same amount and the server logs `checkout_look_refused`.

## Every other Checkout's look

Every Checkout shows a picture and Mesita's brand (Pato, 2026-12-20, MESITA-7563: "images on checkouts remember"), from `_shared/integrations/stripe/checkout-look.ts`:

- **The picture**: the place's first photo (`places.photos[0]`, read by `_shared/places/place-checkout-photo.ts`) on a purchase for a place: a Premier year, upgrade or renewal (`refillCheckoutParams`) and a Commerce debt payment (its debt line). Mesita's app icon (`mesita.ai/apple-icon`) where there is no place, as Mesita One, or no photo. A failed photo read only costs the picture.
- **The brand**: the same `branding_settings` as the add-a-place page.

## The test harness

For exercising the platform webhook's handlers.

**The endpoint.** Mesita's own account (not Connect) sends to `webhook-stripe-platform-event`, signed with `STRIPE_PLATFORM_WEBHOOK_SECRET`; the live endpoint is `we_1UjlswRmAHRbquTxCPWcQ4Y1`. An unsigned POST answers 400 `bad_signature`; an empty secret answers 503 `not_configured`. An endpoint receives only events of its own mode, and the handler ignores (200 `ignored: livemode`) an event whose mode is not its universe's: `STRIPE_MODE` for place adds and Premier, `PAYMENTS_STRIPE_MODE` for the fee events. The endpoint's event list must hold every type `HANDLERS` handles (`_shared/premier/platform-events.ts`); that list is a Stripe dashboard setting. Running the harness in test mode needs a test-mode endpoint with its own secret. Agents never set secrets.

**The fixtures** (`supabase/supabase/seed.sql`, local resets only; on the cloud project use any test place): the place `stripe-harness-seed` (`is_test_place`) and the payer `00000000-0000-4000-8000-0000000064a0` (`stripe-harness-payer@mesita.test`).

**The Stripe CLI** runs from the operator's own machine, logged in to the test account (`stripe login`); an agent does not install it. Every command below is test mode.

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

-- The event rows that were not a clean success.
select id, type, error_code, error_detail, processed_at
  from public.stripe_platform_events where error_code is not null order by received_at desc limit 10;

-- The Stripe Price each platform price charges, per mode.
select price_key, livemode, stripe_product_id, stripe_price_id, unit_amount_cents, updated_at, updated_by
  from public.platform_stripe_prices order by price_key, livemode;
```

A bare `stripe trigger` of a subscription or invoice event is acknowledged as 200 `ignored: unhandled`: Premier sells no subscription ([Premier subscriptions](../premier/subscriptions.md)). To move a real row, open a one-time Premier Checkout, pay it with a test card, then resend its events with `stripe events resend <evt_id>`.
