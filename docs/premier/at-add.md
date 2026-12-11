# Premier at add

How the add-a-place checkout would sell Standard or Premier as a subscription. **Behind the `premier_subscriptions` flag, off in production and never to be turned on**: Premier is a one-time year since 2026-12-11 (MESITA-6696), and Max is no longer offered (the options are Standard and Premier, `PLAN_TIERS`); this page describes dark code kept until its removal: off, the add is the one of [Opens from Google](../creation/opens-from-google.md) (the place only, or with `genesis_premier_plans` on the place + a one-time year of [Premier purchases](purchases.md)), and nothing on this page runs.

## The tier step

`consumer-place-create-get`'s pricing read, with the flag on, always answers the three options, whatever `genesis_premier_plans` says:

| Plan | What it charges now | Then |
|---|---|---|
| 0 Standard | the place, Admin › Pricing's `place_create_cents` (US$10) | nothing; **picked first** (`recommended`) |
| 1 Pro | the place + `premier_pro_cents` (US$100) | renews every year at `renewal_cents` from `renews_on` |
| 2 Max | the place + `premier_max_cents` (US$1,000) | the same, at the Max price |

Pro and Max carry `renews: true`, `renewal_cents` and `renews_on` (a year from today, `YYYY-MM-DD`, UTC); the body adds `mode: "subscription"`. It no longer says `partner_codes: false` (MESITA-6577): a partner code works at every add tier. The phone's paid-add card (`apps/mobile/src/features/place/components/paid-add-card.tsx`) shows each option's total and, under Pro and Max, "Renews {date} at {price} a year, until you turn renewal off" (`search.paid.renews`); it shows the partner code field again, as it does with the flag off. The read still writes `tier_shown` on the add flow ([The add funnel](../creation/add-funnel.md)).

**The doors.** Two: the phone's Add a place (consumer add, and create-on-open's 402 `payment_required`, which opens the same card), and Business › Add and claim on the web and on the phone's Business side ([The Business door](#the-business-door)). The guest web's Add a place calls the phone's `consumer-place-create-start` with the place only: one price, no Pro or Max card ([Landing › Home](../guest-web/home.md)).

## The start

`consumer-place-create-start` with the flag on (`_shared/places/place-create-payment.ts` `startPlaceCreate`):

- **A partner code works at every tier** (MESITA-6577, Pato 2026-12-11: "Referral only works when buying the place, adding the place, not when upgrading subscription of a place that has already being added"). It is checked again as on any add ([The discount at payment](../referrals/discount-at-payment.md)) and takes 10% off what is charged now. Standard is a `pack` row, and the discount is spread over its line. On Pro or Max **the discount comes off the first invoice only**. Both lines charge their list prices, and the yearly line is the plan's own recurring Price, never lowered. Before the Checkout, one Stripe coupon is made for the row: `amount_off` = the row's `discount_cents`, `duration: once`, `max_redemptions: 1`, key `place-create-coupon-<row>`. It rides on the Session as `discounts: [{ coupon }]`, so Stripe charges list − discount today and renews at the full yearly price. The row stores the discounted parts (`discountedLines`), and they add up to `amount_cents`. Migration `20270130124800` dropped `place_creation_payments_subscription_code_check`, the CHECK that refused a code on a subscription row. The discount CHECK (`amount_cents = list_amount_cents - discount_cents`) still binds.
- An upgrade or renewal of a place already added never takes a code: `business-premier-start` and `consumer-premier-refill-start` refuse it `partner_codes_off` ([Premier subscriptions](subscriptions.md)).
- **Standard** (plan 0) is the payment-mode Checkout, a `pack` row.
- **Pro or Max** opens a row with `plan_mode = 'subscription'` and ONE Stripe Checkout in mode `subscription`, card only: the one-time Standard line (the stored "Mesita Standard" Price, or `price_data`) and the yearly line (the stored yearly Pro or Max Price from [The Stripe catalog](../pricing/stripe-catalog.md), or recurring `price_data` with a `catalog_price_missing` line). Both are charged now: no `trial_end`, so Stripe's page shows the total today and the yearly price after. The answer adds `mode: "subscription"` and `renews_on`.
- **Metadata.** The Session: `mesita_kind=place_create`, `place_id` = the payment row's id, `payer_id`, `flow_id`, plus `row_id`, `consumer_id`, `google_place_id`, `plan_tier`, `plan_mode`. `subscription_data.metadata`: `mesita_kind=premier_subscription`, `place_id` = the row's id (until the place exists), `payer_id`, `flow_id`, `tier`, `place_create_row_id`. No `reservation_id`: no `premier_subscriptions` row exists before the place does.
- A start for the same place with an open row of the other mode (the flag turned meanwhile) closes that row's Checkout first, as a plan change does.

Nothing else changes: the address limit, the verdict before any row, three open adds per guest, the 31-minute session.

## Paid, then the place, then the subscription

The row keeps the `place_creation_payments` machine (open → paid → creating → created). No place exists before payment and nothing locks it meanwhile.

1. **Paid.** A session of a subscription row is trusted only in mode `subscription` (and a pack row's never in it), with the row's id, guest, total, currency and Stripe mode. Paid: the row stores `stripe_subscription_id` and the first invoice's PaymentIntent (through `invoice_payments`), so a refund can be made.
   The partner's 50% ([The commission](../referrals/commission.md)) reads that first invoice's PaymentIntent, so it is 50% of what the add charged after the discount. A renewal's invoice is never on the row and pays no commission.
2. **Created.** The shared create core makes the place; the row's plan moves to `pending`. Creating a place writes no owner; choosing Pro or Max is not an upgrade and grants no control.
3. **The plan starts.** The subscription's `metadata.place_id` is set to the place (`POST subscriptions/<id>`, key `place-create-sub-place-<row>`), then `premier_subscription_sync` adopts it into `premier_subscriptions` **under the payment row's id**, from what Stripe says now, with the row's place, payer and tier: one `active` row, `premier_active` true, the level recomputed. A second runner rewrites the same row. `plan_status` → `granted`. An error stays `pending`, retried by the poll and `cron-place-creates-sync`; the third logs `subscription_start_failed`.
4. **The place already has live Premier** (`duplicate`; it cannot happen to a place just made): the subscription is cancelled and the plan's part refunded (`plan_refund_code premier_already_active`); the place stays.

Until step 3, the subscription's own events (`invoice.paid`, `customer.subscription.updated`) find no row and are recorded `unknown_row` on `stripe_platform_events`; after it they rewrite the row as any subscription's ([Premier subscription events](subscription-events.md)).

## Refunds and disputes

- **Two payers for one Google place**: both may pay; the second's create finds the place, its subscription is **cancelled first** (`DELETE subscriptions/<id>`, key `place-create-sub-cancel-<row>`), then the whole payment refunded (`already_exists`), and the guest is opened on the existing place. A cancel that fails for a moment refunds nothing that pass; the cron tries both again. A Stripe refusal (already cancelled, gone) counts as done.
- **Any full refund of a subscription row** (the create failed) cancels the same way first, so a refunded add never renews.
- **Each of these cancels resumes the customer's other collection** ([why](renewal-control.md#other-invoices-keep-being-collected)): Stripe's cancel stops every invoice of the customer, so the same user's other places' renewals get `auto_advance` back. A failure is logged (`collection_resume_failed`) and never holds the refund.
- **Refund or dispute in Stripe** of the add's charge: `charge.refunded` and `charge.dispute.created` find the add's row by PaymentIntent and stamp it, and then also run the Premier rule (`premierChargeRefunded`, `premierDisputeCreated`): a US$10 refund keeps Premier; a refund reaching the Premier line, or a dispute, ends it now. The Premier answer rides as `premier` in the event's answer.

## Pinned by

`_shared/places/place-create-subscription.test.ts` (the Checkout's shape and metadata, a code taken at every tier, its discount on the first invoice only through a once coupon with the yearly line at list, the commission read from the first invoice, flag off unchanged, paid → place → adopted row, two payers, cancel-before-refund, the other place's collection resumed after the cancel, and the Business door charging the consumer door's lines at every tier), `platform-events.test.ts` (the US$10 and the full refund of an add invoice) and `tests/database/place_create_subscription.test.sql` (the columns, the CHECKs, a code on a subscription row, one function, the adoption, migrations `20270128230000` and `20270130124800`).

## The Business door

Business › Add and claim (web-business `/add`, `ClaimSearch` + `AddPlaceDialog` + `AddTierStep`; the phone's Business › Add a place, `features/business/screens/add-screen.tsx`) sells the same three, through `business-place-create` and the same shared code with `door: "business"`. Its body without `action` is still the free create of [Opens from Google](../creation/opens-from-google.md).

- `{ action: "pricing" }`: flag off, `{ tiers: false }` and nothing is written. On, `placeCreatePricing`'s answer plus `tiers: paid`; it mints the flow (door business) and writes `tier_shown`. The dialog reads it each time it opens, never on page load.
- `{ action: "start", google_place_id, plan, return_url, flow_id }`: flag off, 409 `tiers_off`. On, `startPlaceCreateCheckout` with door business: the same rows, prices and Checkout lines as the consumer door (pinned by the test below). `addDoorConfig` drops one switch: "guests may add places" (`create_on_open`) never gated the Business door. Charging off answers `free_mode` and the client adds for free. No partner code is sent: the Business door has no code field, so it charges list prices.
- `{ action: "status", row_id[, cancel] }`: the caller's own row, moved along as `consumer-place-create-get` moves it; another user's is 404.

The screens: the three rows (Standard, Premier Pro, Premier Max, each with its total; Pro and Max with "Renews {date} at {price} a year, until you turn renewal off"), Standard picked, "Paying adds the place; it doesn't make it yours", the no-refund line, and "Pay US$10 · Add and claim". The web goes to Checkout and comes back to `/add?place_create=<row>`; the phone opens Checkout in the system sheet (`openCheckout`, back to `/business/add`). Both ask every 2 s for up to 30 s; created opens the new place's claim; expired, refunded or disputed says so. Choosing Pro or Max grants no control: the place has no owner and the claim is reviewed as for any place.

The payment row's later steps (`add_paid`, `place_added`, `add_abandoned`) take the door of the flow's `add_started` (`flowDoor`), so a Business payment counts as Business in Admin › Pricing.

## The adds alarm

`cron-adds-alarm` (job `alarm-adds`, Mondays 15:05 UTC, migration `20270128243000`; kill switch `select cron.unschedule('alarm-adds')`), `_shared/places/adds-alarm.ts`. It counts the add funnel's `place_added` rows (every door) over the last 14 days against the 28 days before, and rings when the 14 days added under half the baseline's 14-day rate, with a baseline of at least 4 per 14 days. Ringing files one Linear issue for Pato with the numbers (`LINEAR_API_KEY`; `LINEAR_TEAM_ID`, default the Mesita team; `LINEAR_ASSIGNEE_ID`, optional). It changes no switch: turning free adds back on is Pato's call.

**Fails closed.** No `LINEAR_API_KEY`, or a Linear refusal: nothing is filed, an error line `[cron-adds-alarm] linear_key_missing` (or `linear_refused`, `linear_unreachable`) carries the numbers, and the run answers 503, which `cron_http_failures_scan` lists. A quiet week logs `quiet` and answers 200.
