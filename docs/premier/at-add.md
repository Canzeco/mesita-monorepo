# Premier at add

> **Not sold (Pato, 2026-12-17, MESITA-7219).** Adding a place sells the place only, US$20, on every door ([The paid add](../creation/paid-add.md)): "mejor déjalo separado, se me hace menos estafa". Premier is bought on its own, for a place that exists ([Purchases](purchases.md)). From 2026-12-11 to then the add also offered "Add place with Premier" (US$200, the add included); no one bought it. A start asking for it is refused (`parsePlan`). What is below is how Premier rode on an add: the code that grants, renews and refunds such a row stays, so it can come back. To bring it back, give `placeCreateOptions` and `parsePlan` (`_shared/places/place-create-row.ts`) their second option and each Add screen its choice.

When a guest or an owner pays to add a place to Mesita, the add-a-place checkout can sell Premier with it. With `premier_subscriptions` on, it offers two plans, Standard and Premier, and Premier is one Stripe Checkout in mode `subscription` that charges the place and the first year today and renews the year after. The subscription becomes the new place's `premier_subscriptions` row once the place exists. **Behind the `premier_subscriptions` flag, off in production**: off, the add is the one of [Opens from Google](../creation/doors.md) (the place only, or the place plus a [one-time year](purchases.md), whatever `genesis_premier_plans` says), and nothing on this page runs. The add itself is [Creation](../creation/README.md); the code is `_shared/places/place-create-checkout.ts` and `_shared/places/place-create-payment.ts` (the start, the poll and the sweep), with its modules in the same folder: `place-create-row.ts` (the plans and the row), `place-create-session.ts` (the Checkout and its coupon), `place-create-moves.ts` (the row moves and the create), `place-create-plan.ts` (the subscription adopted) and `place-create-refunds.ts` (the cancel and the refunds).

## The tier step

`consumer-place-create-get`'s pricing read, with the flag on, always answers two options, whatever `genesis_premier_plans` says:

| Plan | Charged now | Then |
|---|---|---|
| 0 Standard | the place (Admin › Payments's `place_create_cents`) | nothing; **picked first** (`recommended`) |
| 1 Premier | the place + `premier_pro_cents` | renews every year at `renewal_cents` from `renews_on` |

Premier carries `renews: true`, `renewal_cents` and `renews_on` (a year from today, `YYYY-MM-DD`, UTC); the body adds `mode: "subscription"`. The phone's Add checkout (`apps/mobile/shared/src/features/place/screens/add-pay-screen.tsx`) shows each option's total and, under Premier, "Renews {date} at {price} a year, until you turn renewal off" (`search.paid.renews`), plus the referral code field. The read writes `tier_shown` on the add flow ([The add funnel](../creation/add-funnel.md)).

**The doors.** The phone's Add a place (and create-on-open's 402 `payment_required`, which opens the same card), and Business › Add and claim on the web and on the phone's Business side ([below](#the-business-door)). The guest web's Add a place uses its own anonymous doors, `consumer-place-create-anonymous-get` and `consumer-place-create-anonymous-start`: no sign-in, the place or the place + Premier (MESITA-6756, granted with no payer), and a referral code (MESITA-6759) ([Guest web](../guest-web/README.md)).

## The start

`consumer-place-create-start` with the flag on (`startPlaceCreate`):

- **Standard** (plan 0) is a payment-mode Checkout, a `pack` row.
- **Premier** opens a row with `plan_mode = 'subscription'` and ONE Checkout in mode `subscription`, card only, with two lines: the one-time Standard line (the stored "Mesita Standard" Price, or `price_data`) and the yearly line (the stored yearly Pro Price, Premier's, from [The Stripe catalog](../pricing/stripe-catalog.md), or recurring `price_data`, logged `catalog_price_missing`). Both are charged now: no `trial_end`, so Stripe's page shows today's total and the yearly price after. The answer adds `mode: "subscription"` and `renews_on`.
- **A referral code works at every add tier** and takes 20% off what is charged now ([The discount at payment](../referrals/discount-at-payment.md)). On Standard the discount is spread over the line. On Premier **it comes off the first invoice only**: both lines stay at list price, and one Stripe coupon is made for the row (`amount_off` = the row's `discount_cents`, `duration: once`, `max_redemptions: 1`, key `place-create-coupon-<row>`) and rides on the Session as `discounts: [{ coupon }]`. Stripe charges list − discount today and renews at the full yearly price. The row stores the discounted parts (`discountedLines`), which add up to `amount_cents`; the CHECK `amount_cents = list_amount_cents - discount_cents` binds. An upgrade or renewal of a place already added never takes a code ([Premier subscriptions](subscriptions.md#the-doors)).
- **Metadata.** The Session: `mesita_kind=place_create`, `place_id` = the payment row's id, `payer_id`, `flow_id`, `row_id`, `consumer_id`, `google_place_id`, `plan_tier`, `plan_mode`. `subscription_data.metadata`: `mesita_kind=premier_subscription`, `place_id` = the row's id (until the place exists), `payer_id`, `flow_id`, `tier`, `place_create_row_id`. No `reservation_id`: no `premier_subscriptions` row exists before the place does.
- A start for the same place with an open row of the other mode (the flag turned meanwhile) closes that row's Checkout first, as a plan change does.

Everything else is the normal add: the address limit, the verdict before any row, three open adds per guest, the 31-minute session.

## Paid, then the place, then the subscription

The row keeps the `place_creation_payments` machine (open → paid → creating → created). No place exists before payment.

1. **Paid.** A subscription row's session is trusted only in mode `subscription` (and a pack row's never in it), with the row's id, guest, total, currency and Stripe mode. The row stores `stripe_subscription_id` and the first invoice's PaymentIntent (found through `invoice_payments`), so a refund can be made. The referrer's 50% commission ([The commission](../referrals/commission.md)) reads that first invoice, so it is 50% of what the add charged after the discount; a renewal pays no commission.
2. **Created.** The shared create core makes the place and the row's plan moves to `pending`. Creating a place writes no owner: choosing Premier grants no control.
3. **The plan starts.** The subscription's `metadata.place_id` is set to the new place (`POST subscriptions/<id>`, key `place-create-sub-place-<row>`), then `premier_subscription_sync` adopts it into `premier_subscriptions` **under the payment row's id**, from what Stripe says now: one `active` row, `premier_active` true, the level recomputed. A second runner rewrites the same row. `plan_status` → `granted`. On an error the plan stays `pending` and the poll and `cron-place-creates-sync` retry; the third failure logs `subscription_start_failed`.
4. **The place already has live Premier** (cannot happen to a place just made): the subscription is cancelled and the plan's part refunded (`plan_refund_code premier_already_active`); the place stays.

Until step 3 the subscription's own events (`invoice.paid`, `customer.subscription.updated`) find no row and are recorded `unknown_row` on `stripe_platform_events`; after it they rewrite the row like any subscription's ([Subscription events](subscription-events.md)).

## Refunds and disputes

- **Two payers for one Google place.** Both may pay. The second's create finds the place; its subscription is **cancelled first** (`DELETE subscriptions/<id>`, key `place-create-sub-cancel-<row>`), then the whole payment is refunded (`already_exists`), and the guest is opened on the existing place. A cancel that fails for a moment refunds nothing that pass; the cron tries both again. A Stripe refusal (already cancelled, gone) counts as done.
- **Any full refund of a subscription row** (the create failed) cancels the same way first, so a refunded add never renews.
- **Each cancel resumes the customer's other collection** ([why](renewal-control.md#other-invoices-keep-being-collected)). A failure is logged `collection_resume_failed` and never holds the refund.
- **A refund or dispute made in Stripe** of the add's charge: `charge.refunded` and `charge.dispute.created` find the add's row by PaymentIntent and stamp it, then run the Premier rule (`premierChargeRefunded`, `premierDisputeCreated`). A refund of only the place's part keeps Premier; a refund reaching the Premier line, or any dispute, ends it now. The Premier answer rides as `premier` in the event's answer.

## The Business door

Business › Add and claim (web-business `/places`: `ClaimSearch`, `AddPlaceDialog`, `AddTierStep`; the phone's Business › Add a place, `features/business/screens/add-screen.tsx`; shared step logic `_shared/business/add-tier-step.ts`) sells the place through `business-place-create`, with `door: "business"`. Its body without `action` is the free create of [Opens from Google](../creation/doors.md); while adding is paid it answers 402 `payment_required`, so an older phone app cannot add for free.

- `{ action: "pricing" }`: flag off, `{ tiers: false }` and nothing is written. On, the pricing answer plus `tiers: paid` (`paid` is Configurations › Creation's charging switch); it mints the flow (door business) and writes `tier_shown`. The dialog reads it each time it opens.
- `{ action: "start", google_place_id, plan, return_url, flow_id[, partner_code] }`: no flag gates it; the same rows, prices and Checkout lines as the consumer door. The "guests may add places" switch (`create_on_open`) never gates this door. Charging off answers `free_mode` and the client adds for free. A referral code (`partner_code`, the dialog's code field) takes 20% off.
- `{ action: "status", row_id[, cancel] }`: the caller's own row, moved along as `consumer-place-create-get` moves it; another user's is 404.

The screens: one row, the place and its total, then "Paying adds the place; it doesn't make it yours", the no-refund line, and "Pay US$20 · Add and claim". The web goes to Checkout and returns to `/places?place_create=<row>`; the phone opens Checkout in the system sheet (`openCheckout`, back to `/business/add`). Both ask every 2 s for up to 30 s; created opens the new place's claim; expired, refunded or disputed says so. The claim is reviewed as for any place.

The row's later funnel steps (`add_paid`, `place_added`, `add_abandoned`) take the door of the flow's `add_started` (`flowDoor`), so a Business payment counts as Business in Admin › Payments.

## The adds alarm

`cron-adds-alarm` (pg_cron `alarm-adds`, Mondays 15:05 UTC; `_shared/places/adds-alarm.ts`; kill switch `select cron.unschedule('alarm-adds')`) watches the add funnel. It counts `place_added` rows (every door) over the last 14 days against the 28 days before, and rings when the last 14 days added under half the baseline's 14-day rate, with a baseline of at least 4 per 14 days. Ringing files one Linear issue for Pato with the numbers (`LINEAR_API_KEY`; `LINEAR_TEAM_ID`, default the Mesita team; optional `LINEAR_ASSIGNEE_ID`). It changes no switch. It fails closed: with no key or a Linear refusal nothing is filed, an error line (`linear_key_missing`, `linear_refused`, `linear_unreachable`) carries the numbers, and the run answers 503, which `cron_http_failures_scan` lists. A quiet week logs `quiet` and answers 200.

Pinned by `_shared/places/place-create-subscription.test.ts`, `_shared/premier/platform-events.test.ts` and `tests/database/place_create_subscription.test.sql`.
