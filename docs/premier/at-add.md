# Premier at add

> **Not sold (Pato, 2026-12-17, MESITA-7219).** Adding a place sells the place only, US$20, on every door ([The paid add](../creation/paid-add.md)): "mejor déjalo separado, se me hace menos estafa". Premier is bought on its own, for a place that exists ([Purchases](purchases.md)). From 2026-12-11 to then the add also offered "Add place with Premier" (US$200, the add included); no one bought it. A start asking for it is refused (`parsePlan`). What is below is how Premier rode on an add: the code that grants, renews and refunds such a row stays, so it can come back. To bring it back, give `placeCreateOptions` and `parsePlan` (`_shared/places/place-create-row.ts`) their second option and each Add screen its choice.

Premier rode on an add as a **one-time year** (a second line on the same payment-mode Checkout, granted through `premier_add_days` once the place exists, its part refunded alone when the grant is refused) and, behind the retired `premier_subscriptions` flag, as a **yearly subscription** in a mode-`subscription` Checkout. The subscription mode is deleted (MESITA-7312): no row was ever opened in it, and a session in mode `subscription` never pays an add row (`mismatch` `mode`). The one-time machinery stays in `_shared/places/`: `place-create-row.ts` (the plans and the row), `place-create-session.ts` (the Checkout), `place-create-moves.ts` (the row moves and the create), `place-create-plan.ts` (the year granted) and `place-create-refunds.ts` (the refunds). The add itself is [Creation](../creation/README.md).

A refund or dispute made in Stripe of an add's charge (`charge.refunded`, `charge.dispute.created`) finds the add's row by PaymentIntent and stamps it ([The paid add](../creation/paid-add.md)).

## The Business door

Business › Add and claim (web-business `/places`: `ClaimSearch`, `AddPlaceDialog`, `AddTierStep`; the phone's Business › Add a place, `features/business/screens/add-screen.tsx`; shared step logic `_shared/business/add-tier-step.ts`) sells the place through `business-place-create`, with `door: "business"`. Its body without `action` is the free create of [Opens from Google](../creation/doors.md); while adding is paid it answers 402 `payment_required`, so an older phone app cannot add for free.

- `{ action: "pricing" }`: the pricing answer plus `tiers: paid` (`paid` is Settings › Places › Creation's charging switch); it mints the flow (door business) and writes `tier_shown`. The dialog reads it each time it opens.
- `{ action: "start", google_place_id, plan, return_url, flow_id[, partner_code] }`: no flag gates it; the same rows, prices and Checkout lines as the consumer door. The "guests may add places" switch (`create_on_open`) never gates this door. Charging off answers `free_mode` and the client adds for free. A referral code (`partner_code`, the dialog's code field) takes 20% off.
- `{ action: "status", row_id[, cancel] }`: the caller's own row, moved along as `consumer-place-create-get` moves it; another user's is 404.

The screens: one row, the place and its total, then "Paying adds the place; it doesn't make it yours", the no-refund line, and "Pay US$20 · Add and claim". The web goes to Checkout and returns to `/places?place_create=<row>`; the phone opens Checkout in the system sheet (`openCheckout`, back to `/business/add`). Both ask every 2 s for up to 30 s; created opens the new place's claim; expired, refunded or disputed says so. The claim is reviewed as for any place.

The row's later funnel steps (`add_paid`, `place_added`, `add_abandoned`) take the door of the flow's `add_started` (`flowDoor`), so a Business payment counts as Business in Admin › Tickets › Sales.

## The adds alarm

`cron-adds-alarm` (pg_cron `alarm-adds`, Mondays 15:05 UTC; `_shared/places/adds-alarm.ts`; kill switch `select cron.unschedule('alarm-adds')`) watches the add funnel. It counts `place_added` rows (every door) over the last 14 days against the 28 days before, and rings when the last 14 days added under half the baseline's 14-day rate, with a baseline of at least 4 per 14 days. Ringing files one Linear issue for Pato with the numbers (`LINEAR_API_KEY`; `LINEAR_TEAM_ID`, default the Mesita team; optional `LINEAR_ASSIGNEE_ID`). It changes no switch. It fails closed: with no key or a Linear refusal nothing is filed, an error line (`linear_key_missing`, `linear_refused`, `linear_unreachable`) carries the numbers, and the run answers 503, which `cron_http_failures_scan` lists. A quiet week logs `quiet` and answers 200.

Pinned by `_shared/places/place-create-payment.test.ts` and `_shared/premier/platform-events.test.ts`.
