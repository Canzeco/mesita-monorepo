# Take over billing

When a guest pays a place's Premier and the place's owner wants to pay it instead, the owner **takes over**: a new subscription on the owner's card that starts the day the guest's year ends, so no year is billed twice and no paid day is lost. Stripe cannot move a subscription between customers, so this is the only way billing changes hands. This page also covers cancelling a take-over, a first charge that fails, and the offer an owner gets when a guest's year ends with no take-over. **Behind the `premier_subscriptions` flag, off in production.** The door is `take_over` on the [renewal doors](renewal-control.md#the-doors); the code is `_shared/premier/take-over-start.ts` (the take-over Checkout) and `take-over-cancel.ts` (its cancel and the daily sweep), reached from `renewal-control.ts`.

## Starting a take-over

1. **Checks.** The tier: only Premier (1); the retired Max (2) answers 400 `tier_retired`, as every Premier start does (MESITA-7008). The place (`not_found`, `archived`, `unlisted`); only the live owner (`claim_required`, `owner_only`, `place_managed_by_owner`, as the subscription start); a paid row of someone else (an owner who pays already: 409 `take_over_not_needed`); no take-over already `scheduled` (409 `take_over_scheduled`); the payer's period end at least 49 hours away (Stripe's 48-hour trial minimum, plus room to pay the Checkout), else 409 `take_over_too_late`.
2. **An open take-over.** The same owner's Checkout for the same tier is answered again (`resumed`); any other is closed at Stripe and its row deleted. One already paid belongs to the webhook: 409 `take_over_scheduled`.
3. **The payer's renewal off**, at Stripe, then on the row, before anything opens.
4. **The reservation**: a `pending_scheduled` row for the owner (its own one-per-place index; not counted by `premier_active`). A second at once: 409 `in_progress`.
5. **The Checkout**: the subscription Checkout of [the doors](subscriptions.md#the-doors) (the stored yearly Price or `price_data`, card only, `Idempotency-Key` = the row id) with `subscription_data.trial_end` = the payer's period end, so the card is taken now and billing starts on that date. Its metadata adds `take_over_of` = the payer's row. A Stripe refusal deletes the row (502 `checkout_create_failed`, `retryable` false); a timeout leaves it for [the sync net](sync-net.md) (502, `retryable` true).

Then the webhook ([Subscription events](subscription-events.md)): the paid Checkout turns the row `scheduled` (Stripe `trialing`) and makes sure the payer's renewal is off. At the period end the payer's subscription ends (`canceled`) and the owner's turns `active`, the payer's row retired first in the same transaction, in either event order. A first charge that fails is `past_due` and keeps the tier through Stripe's retries.

No mid-period change: an owner who wants Max picks Max in the take-over Checkout, from the period end.

## Cancel a take-over

A take-over charges nothing until the payer's period end, so its own payer (the owner) can stop it until then. When the caller of `renewal_off` pays the place's `scheduled` or `pending_scheduled` row, that row is the one acted on, not the guest's:

- **`scheduled`**: Stripe is read first. Still `trialing` with `trial_end` ahead: cancelled at Stripe now (`DELETE subscriptions/{id}`), then the row synced (→ `canceled`). Already cancelled at Stripe: synced. Already billed (the trial-end webhook late or lost): never deleted; the row is synced (→ `active`, which retires the guest's row) and its renewal turned off instead (answer `status: "active"`, `billed: true`).
- **`pending_scheduled`**: the open Checkout is expired at Stripe and the row deleted. A Checkout already paid is the webhook's in a moment: 409 `in_progress`, press again.
- **The guest's row is untouched**: its renewal stays off and its year runs to the end.
- **The owner seat is lost** (a revoked or expired claim) before the start date: the daily sweep (`sweepTakeOvers`, run first by `cron-premier-renewal-reminders` at 16:00 UTC) cancels any `scheduled` row whose payer no longer holds the live owner seat, the same way; one Stripe already billed is synced and skipped (`billed`). A seat lost within a day of the start date can still bill once, since the sweep is daily.
- **Seven days before** its first charge the owner is reminded ([The renewal reminder](renewal-reminder.md)); Me › Plan's **Turn off renewal** cancels it.

## A first charge that failed

If a take-over's first charge fails, Stripe retries it for weeks, and renewal off alone would let a retry charge a year its payer declined. So when Stripe says the subscription's charge is failing (`past_due`, `unpaid` or `incomplete`) and none of its invoices ever took money (Stripe's $0 trial invoice counts as nothing; one paid from credit balance counts as paid; a list of paid invoices longer than one page counts as paid), `renewal_off` cancels it at Stripe now (`DELETE subscriptions/{id}`, `invoice_now=false`, `prorate=false`), then the row (→ `canceled`, the place back to Standard). It applies whether the row still says `scheduled` or is already `past_due` (the answer adds `unpaid_canceled: true`), and the sweep cancels such a row the same way. Nothing was received, so nothing is refunded.

A subscription that has paid any invoice keeps the normal rule: only its renewal goes off, and Stripe's retries of its open invoice run on ([A failed renewal](failed-renewal.md)).

## When a guest's year ends with no take-over

An owner may not have asked for a take-over, or asked too late. So when a guest's subscription on a claimed place ends, the owner is offered the place once:

- **When.** The row turns `canceled` (`customer.subscription.deleted`, or any later event read back as ended), whatever ended it: renewal off, the retries ran out, a refund or a dispute. The place drops to Standard in the same transaction.
- **Who.** The place's live owner when the row ends, only when not the payer. Nothing for an unclaimed place (`no_owner`), an owner who paid (`owner_paid`), or a place that still holds a `scheduled`, `active` or `past_due` row (`take_over_scheduled`).
- **Once.** `premier_take_over_notice(row)` (SQL, service role only) writes one Me › Notifications row of kind `premier_take_over`, keyed `<row id>:premier_take_over` (partial unique index `consumer_notifications_premier_take_over_key`). Payload: `key`, `subscription_id`, `place_id`, `place_name`, `place_photo_url`, `tier`, `ended_at`, `livemode`.
- **The push** goes through the one sender (`_shared/notifications/push.ts`) behind the switch `premier_billing` (on by default). Title: the place's name; body (`push-text.ts` `premier.take_over`): "The Premier a guest paid for here ended; the place is Standard now. Subscribe to keep it Premier." `data` carries the kind and the place's name only. A device that registers later is offered it (`premierTakeOverCatchUp` in `consumer-push-register`).
- **The link.** The Me › Notifications row (`notifications.premierTakeOver`) opens Business › Premier on the web (`business.mesita.ai/places/<id>/premier`) in the in-app sheet, where the owner subscribes through `business-premier-start`. The phone's own Premier page does not sell a subscription.
- A failure to write the row answers 5xx; Stripe delivers the event again. The code is `premierTakeOverSender` (`_shared/premier/subscription-notices.ts`), called by `applySubscription` after the row is written.

Pinned by `_shared/premier/renewal-control.test.ts`, `_shared/premier/subscription-events.test.ts` (one offer per ended subscription; take-over ordering), `cron-premier-sync/lapsed.test.ts` and `tests/database/premier_take_over_notice.test.sql`.
