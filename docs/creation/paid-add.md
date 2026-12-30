# The paid add

While **Charge to add a place** is on, a guest who adds a place that is **not yet on Mesita** pays **US$20, one time** through a Stripe Checkout first (the price below; never shown or charged as yearly, and never credited toward Premier), and the place is created only after Stripe says paid. The charge exists to stop abuse: every create spends Google and OpenAI money. Opening a place already on Mesita stays free, and admin creates are never charged. This page covers the price, the limits, the payment ledger, the anonymous guest-web add, the create after payment and the refunds. All the money moves live in `supabase/supabase/functions/_shared/places/`: `place-create-payment.ts` holds the return poll, the sweep and the guest's view; `place-create-poll.ts` wires that poll to the doors that answer a `row_id`; `place-create-store.ts` the store (the one writer of `place_creation_payments`); `place-create-start.ts` the start; `place-create-row.ts` the row, the products and their prices; `place-create-session.ts` the Checkout's parameters, Stripe's idempotency keys and the session check; `place-create-moves.ts` the moves, the settle and the create; `place-create-plan.ts` the plan's track; `place-create-refunds.ts` the refunds. The start's door wiring is `_shared/places/place-create-checkout.ts`.

## The price and the switches

- **Charge to add a place** (`enrichConsumerCreatePaid`) and **Starts per hour per IP** (`enrichConsumerCreateStartsPerIpHour`) live on Admin › Settings › Places › Creation ([the Creation page](creation-page.md)).
- The price is Admin › Pricing' `platform_prices.place_create_cents`, US$20 (migration `20270201150100`), one US$ price for every country ([Pricing](../pricing/README.md)). Nothing looks up a country to price the add: the pricing read takes no place and ignores a sent `google_place_id`.
- The checkout start reads the prices strictly: a failed read or a missing row answers 503 `prices_unavailable` and opens nothing, never a seed price. Every start logs `place_create_priced` with the amounts charged.
- The money settings load strictly too (`loadEnrichmentConfigStrict`): a failed read fails closed.

## Limits

There is **no limit on how many places an account adds**, by day or by month, charging on or off. The paid add is guarded by the payment itself, at most **3 open checkouts per guest** (`MAX_OPEN_PER_GUEST`), Creation's starts per hour per IP (hashed, `place_create_ip_hits`), the place-already-on-Mesita check and the verdict. The free and Business adds are guarded by the place-already-on-Mesita check and the verdict.

**Guest previews per day** (`enrichConsumerCreatesPerDay`) is not an add limit: it counts only the Add sheet's previews over `place_creation_attempts` (`consumePreviewQuota`), because each preview costs one Google Details call. Its refusal is 429 `create_quota_exceeded`.

The per-account add limits (the daily `places_added_per_account_day` and the monthly `enrichConsumerCreatesPerMonth`) were removed on 2026-12-07; nothing counts adds.

## Pricing read and start

- **`consumer-place-create-get`** with body `{}` answers the pricing: `paid`, `price_cents`, `currency: "usd"`, the no-refund copy and `options`, a list of one: the place (plan 0, US$20). It stays a list for phone apps already installed, which show the single price. Premier is not sold with an add (Pato, 2026-12-17: "mejor déjalo separado", MESITA-7219); it is bought for a place that exists, on its [own doors](../premier/purchases.md). With a `flow_id` or `start_flow: true` it also writes the add flow's step ([the add funnel](add-funnel.md)). With `{ row_id }` it reads and advances the caller's own payment row (the Checkout return poll); with `{ row_id, cancel: true }` it handles Checkout's cancel. Another guest's row is 404 `not_found`.
- **`consumer-place-create-start`** (signed in, no anonymous session) with `{ google_place_id, return_url, plan?, partner_code?, flow_id? }`. In order: the input; the create-on-open switch (`create_off`); a place Mesita holds opens free with no row (`exists: true`); charging off answers `free_mode` (the app then calls the free create); the per-IP meter (`slow_down`); the verdict on Google's preview, which counts against Guest previews per day; in which a listing that is a held place under [a new Google ID](../places/data-model.md#the-google-id-and-its-history) opens free too, and a check nobody answered stops the start (`google_unreachable`), never a charge; then the ledger row and a Stripe Checkout. Refusals: `sign_in`, `invalid`, `create_off`, `too_many_open`, `slow_down`, the partner-code codes (`not_found`, `expired`, `own_code`, `partner_codes_off`), 429 `create_quota_exceeded`, 503 `stripe_unavailable` or `not_configured`. The verdict runs before payment and again at create.

## The ledger

`place_creation_payments` is EF-only (RLS on, no grants) and carries `livemode`. Every move is one conditional `UPDATE … RETURNING`, so two runners racing on a row move it once:

`open` → `paid` → `creating` → `created`; `creating` back to `paid` on a temporary error while attempts are under 3; `refund_pending` → `refunded` (or `disputed`); `open` → `expired` (Stripe expired it, the guest cancelled, or no session after 10 minutes).

The Checkout is mode `payment` on Mesita's own platform account, card only, USD. One open row per guest and place: a second start returns the open row with its own tier and amounts.

**What a row stores.** `plan_tier` (0 the place; 1, with a year of Premier, and 2, with Max, only on rows opened before MESITA-7219 and MESITA-6696; a start asking for either is 400 `invalid`), `place_amount_cents`, `plan_amount_cents` and `amount_cents`, the total charged. CHECKs: with a split, `amount_cents = place_amount_cents + plan_amount_cents`; tier 0 has no plan amount; a tier above 0 has one. `amount_cents` is 50–200,000 cents, `place_amount_cents` 50–10,000. The one SQL writer is `place_create_open(...)`, no overload; called without the split it stores the total as the place amount. A referral code takes 20% off: US$16, and the referrer earns 50% of what was charged ([Referrals](../referrals/README.md)); the row stores the discounted parts and keeps `list_amount_cents` and `discount_cents`. How Premier rode on an old row (the plan track) is [Premier at add](../premier/at-add.md).

## Create after paid

The place is created only from a paid row, in the background, by `createMinimalPlace` with the row's id stamped on `places.creation_payment_id`, so a retried create that finds its own place moves to `created` instead of refunding. Three runners move rows, each reading the Checkout session from Stripe and trusting it only when its id, row, guest, amount, currency and mode match:

- the return poll, `consumer-place-create-get`;
- the platform webhook, `webhook-stripe-platform-event` (`checkout.session.completed` and `.expired`, `charge.refunded`, `charge.dispute.created` and `.closed`);
- the cron, `cron-place-creates-sync` (pg_cron job `sync-place-creates`, every 5 minutes): marks paid, creates for a guest who never came back, re-claims creates stuck over 5 minutes, expires, retries refunds, and logs one hourly line.

There is no receipt line.

The created place is **building** for about two minutes while its first build runs ([Create](create.md)). The return poll answers `place: { id, slug, building: true }` until the place is live, so the add screen says it is being added (a guest never reads that a place is building, MESITA-7433) until `building` goes away; mesita.ai then offers its page ([Waiting for the place](../guest-web/add-a-place.md#waiting-for-the-place)), the others open it; a start for a place another guest is still building answers `exists: true` with the same flag. A build that fails still publishes the place on its quick profile, so a paid add never ends on a hidden place and never refunds for a failed build.

## Refunds

A refund is automatic, with one idempotency key per row, when the create fails 3 times, the verdict refuses at create, or another create made the place meanwhile (the guest then gets that place). Stripe keeps its fee. A refund or dispute made in Stripe stamps the row.

## The add with no sign-in

mesita.ai's Add a place (`apps/web-landing`) and the phone app's Add a place (a visitor with no account, MESITA-6761) pay without an account. `consumer-place-create-anonymous-start` is the signed start with no payer, sharing its price read and Checkout lines (`chargeSetup`, `setupDeps`), so both charge the same. Its row has `consumer_id` null and `anonymous` true (only this door sets the mark; a CHECK keeps a marked row free of any guest). The row sells the place, priced like the signed door. A referral code works as on the signed door (MESITA-6759), no Stripe Customer is named, no add flow is written.

Limits: the caller's address must be known (else 400 `address_unknown`); a place Mesita holds opens with no Google read and no row; one of Creation's starts per address per hour is taken **before** the paid Google read, whatever the verdict (`addressSlotFirst`); the Google read also takes a slot of `google_suggests_per_caller_hour` by a keyed hash of the address (429 `slow_down`). No open-row cap applies. Charging off answers `free_mode` and the web sends the guest to the app, which asks to sign in.

`consumer-place-create-anonymous-get` is the pricing read (plus `approx_pesos_per_usd`, a label for [the web box's pesos](../guest-web/add-a-place.md); the charge is always dollars), the referral code check (`partner_code` + `list_cents`, one slot of `partner_code_checks_per_session` per hashed address) and the return poll for anonymous rows only; the row id is the capability. Only a row marked `anonymous` is served: a guest's row, or a deleted guest's (`consumer_id` is `ON DELETE SET NULL`, so null alone proves nothing), answers 404. Once paid, the return, the webhook and the cron create the place exactly as for a signed row, with no owner; it is claimed later like any place.

## The free test add (temporary)

Under the black button, mesita.ai's Add a place box shows a grey **Test: add it free** ("Prueba: agrégalo gratis"), which adds the place with no payment (Pato, 2026-12-28: "add for the moment test add button below black to add a place for free", MESITA-8121). Anyone on the page sees it while the flag `free_test_add` is on ([Feature flags](../operations/feature-flags.md)); it also ends by itself on 2027-01-12 (`FREE_TEST_ENDS`). Only mesita.ai has it, not the phone app nor Mesita Business.

It is `consumer-place-create-anonymous-start` with `{ google_place_id, free_test: true }`, answered by `_shared/places/free-test-add.ts` before anything about Stripe. In order: the flag and the date (404 `not_available`); Creation's add switch (`create_off`); a place Mesita holds opens and counts nothing; a payment now being turned into this place (`payment_running`), so a payer is not refunded for a test; one of the address's tests per hour, counted apart from paid starts with the same number (`slow_down`); one of the day's, **20 for everyone together** (`free_test_adds_per_day`, [Limits](../admins/limits.md), 429 `test_limit`). A gate that cannot be read refuses, and so does the day's limit when it is missing or switched off. The day's slot goes back only when the create refuses before saving anything. The place is the ordinary created place: no owner, no payment row, no referral commission.

[The same window as a paid add](../guest-web/add-a-place.md#waiting-for-the-place) then waits, asking with `free_test_check: true`, which only looks the place up. Closing it does not stop the add.
