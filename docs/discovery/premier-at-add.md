# Premier at add

How the add-a-place checkout sells Standard, Premier Pro or Premier Max (pricing plan step 3, MESITA-6466). **Behind the `premier_subscriptions` flag, which is off**: off, the add is exactly the one of [Opens from Google](../create-enrich-edit/opens-from-google.md) (the place only, or with `genesis_premier_plans` on the place + a one-time year of [Premier purchases](premier-purchases.md)), and nothing on this page runs.

## The tier step

`consumer-place-create-get`'s pricing read, with the flag on, always answers the three options, whatever `genesis_premier_plans` says:

| Plan | What it charges now | Then |
|---|---|---|
| 0 Standard | the place, Admin › Pricing's `place_create_cents` (US$10) | nothing; **picked first** (`recommended`) |
| 1 Pro | the place + `premier_pro_cents` (US$100) | renews every year at `renewal_cents` from `renews_on` |
| 2 Max | the place + `premier_max_cents` (US$1,000) | the same, at the Max price |

Pro and Max carry `renews: true`, `renewal_cents` and `renews_on` (a year from today, `YYYY-MM-DD`, UTC); the body adds `mode: "subscription"` and `partner_codes: false`. The phone's paid-add card (`apps/mobile/src/features/place/components/paid-add-card.tsx`) shows each option's total and, under Pro and Max, "Renews {date} at {price} a year, until you turn renewal off" (`search.paid.renews`); it hides the partner code field. The read still writes `tier_shown` on the add flow ([The add funnel](../create-enrich-edit/add-funnel.md)).

**The doors.** The phone's Add a place (consumer add, and create-on-open's 402 `payment_required`, which opens the same card) is the one door today. Business › Add and claim is still the free create (`business-place-create`); its tier step is a follow-up issue (the Business app and the phone's Business side are other workspaces' footprint). The guest web is browse-only and has no add door.

## The start

`consumer-place-create-start` with the flag on (`_shared/places/place-create-payment.ts` `startPlaceCreate`):

- A sent `partner_code` is refused `partner_codes_off` before anything opens: referral discounts do not apply to Standard, Pro or Max (a reversible `decision:` on MESITA-6466 until Pato says otherwise). The table refuses it too (`place_creation_payments_subscription_code_check`).
- **Standard** (plan 0) is today's payment-mode Checkout, a `pack` row.
- **Pro or Max** opens a row with `plan_mode = 'subscription'` and ONE Stripe Checkout in mode `subscription`, card only: the one-time Standard line (the stored "Mesita Standard" Price, or `price_data`) and the yearly line (the stored yearly Pro or Max Price from [The Stripe catalog](stripe-catalog.md), or recurring `price_data` with a `catalog_price_missing` line). Both are charged now: no `trial_end`, so Stripe's page shows the total today and the yearly price after. The answer adds `mode: "subscription"` and `renews_on`.
- **Metadata (C5).** The Session: `mesita_kind=place_create`, `place_id` = the payment row's id, `payer_id`, `flow_id`, plus `row_id`, `consumer_id`, `google_place_id`, `plan_tier`, `plan_mode`. `subscription_data.metadata`: `mesita_kind=premier_subscription`, `place_id` = the row's id (until the place exists), `payer_id`, `flow_id`, `tier`, `place_create_row_id`. No `reservation_id`: no `premier_subscriptions` row exists before the place does.
- A start for the same place with an open row of the other mode (the flag turned meanwhile) closes that row's Checkout first, as a plan change does.

Nothing else changes: the address limit, the verdict before any row, three open adds per guest, the 31-minute session.

## Paid, then the place, then the subscription

The row keeps the `place_creation_payments` machine (open → paid → creating → created). No place exists before payment; no 30-minute lock; `place_being_added` is unused.

1. **Paid.** A session of a subscription row is trusted only in mode `subscription` (and a pack row's never in it), with the row's id, guest, total, currency and Stripe mode. Paid: the row stores `stripe_subscription_id` and the first invoice's PaymentIntent (through `invoice_payments`), so a refund can be made.
2. **Created.** The shared create core makes the place; the row's plan moves to `pending`. Creating a place writes no owner; choosing Pro or Max is not an upgrade and grants no control.
3. **The plan starts.** The subscription's `metadata.place_id` is set to the place (`POST subscriptions/<id>`, key `place-create-sub-place-<row>`), then `premier_subscription_sync` adopts it into `premier_subscriptions` **under the payment row's id**, from what Stripe says now, with the row's place, payer and tier: one `active` row, `premier_active` true, the level recomputed. A second runner rewrites the same row. `plan_status` → `granted`. An error stays `pending`, retried by the poll and `cron-place-creates-sync`; the third logs `subscription_start_failed`.
4. **The place already has live Premier** (`duplicate`; it cannot happen to a place just made): the subscription is cancelled and the plan's part refunded (`plan_refund_code premier_already_active`); the place stays.

Until step 3, the subscription's own events (`invoice.paid`, `customer.subscription.updated`) find no row and are recorded `unknown_row` on `stripe_platform_events`; after it they rewrite the row as any subscription's ([Premier subscription events](premier-subscription-events.md)).

## Refunds and disputes

- **Two payers for one Google place** (today's rule): both may pay; the second's create finds the place, its subscription is **cancelled first** (`DELETE subscriptions/<id>`, key `place-create-sub-cancel-<row>`), then the whole payment refunded (`already_exists`), and the guest is opened on the existing place. A cancel that fails for a moment refunds nothing that pass; the cron tries both again. A Stripe refusal (already cancelled, gone) counts as done.
- **Any full refund of a subscription row** (the create failed) cancels the same way first, so a refunded add never renews.
- **Refund or dispute in Stripe** of the add's charge: `charge.refunded` and `charge.dispute.created` find the add's row by PaymentIntent and stamp it as before, and then also run the Premier rule (`premierChargeRefunded`, `premierDisputeCreated`): a US$10 refund keeps Premier; a refund reaching the Premier line, or a dispute, ends it now. The Premier answer rides as `premier` in the event's answer.

## Pinned by

`_shared/places/place-create-subscription.test.ts` (the Checkout's shape and metadata, the code refusal, flag off unchanged, paid → place → adopted row, two payers, cancel-before-refund), `platform-events.test.ts` (the US$10 and the full refund of an add invoice) and `tests/database/place_create_subscription.test.sql` (the columns, the CHECKs, one function, the adoption, migration `20270128230000`).

## Not yet

- Business › Add and claim's tier step (Business app, phone Business side).
- The weekly alarm that files a Linear issue when adds fall more than 50% against the four-week baseline over 14 days: it only matters once go-live (C20) turns the free paths off, and needs a Linear key in EF secrets.
