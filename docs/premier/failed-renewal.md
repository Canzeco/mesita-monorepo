# A failed renewal

When the yearly charge of a [Premier subscription](subscriptions.md) fails, the place keeps its tier while Stripe retries the card; if every retry fails, Stripe cancels the subscription and the place drops to Standard. The payer is told once when a renewal fails and once when Premier ends; an owner who does not pay gets an outbox row, and is offered the place when it ends. **Behind the `premier_subscriptions` flag, off in production**: no subscription exists, so nothing here runs. The events themselves are [Subscription events](subscription-events.md).

## The tier

- **Stripe retries on its own schedule.** A failed renewal invoice turns the subscription `past_due` at Stripe; `invoice.payment_failed` and `customer.subscription.updated` land the row `past_due`. `place_premier_recompute` counts `past_due`, so the place keeps its tier, and the "Promoted" label, through every retry.
- **A paid retry** (`invoice.paid`) turns the row `active` again; the period moves on.
- **After the last retry Stripe cancels the subscription.** Stripe dunning is set to "cancel the subscription" after the last retry (a dashboard setting: set it in the test dashboard for the harness; the live account needs the same setting before the flag goes on). `customer.subscription.deleted` lands the row `canceled`, and the place's level drops to Standard in the same transaction (`premier_subscription_sync` calls `place_premier_recompute`; the webhook never writes `premier_tier`). If dunning were left on "mark unpaid", Stripe's `unpaid` maps to `past_due` and the tier would hold: the setting matters.

## Who is told

| When | The payer | The owner, when not the payer |
|---|---|---|
| a renewal fails (Stripe `past_due` or `unpaid`) | one Me › Notifications row `premier_renewal_failed` and one push; Stripe's own failed-payment email | one `premier_owner_emails` row |
| Stripe's retries ran out (`canceled`, `cancellation_details.reason` `payment_failed`) | one row `premier_ended` and one push | one `premier_owner_emails` row |

- **Once each.** A failed renewal is told once per invoice: Stripe's later retries of the same invoice, a replayed event and `customer.subscription.updated` carrying the same state write nothing more. The end is told once per subscription. The key is `<row id>:<kind>:<invoice id>` (or `end`), held by the partial unique index `consumer_notifications_premier_notice_key` and by `premier_owner_emails`' unique (subscription, kind, key).
- **The owner is also offered the place** when a guest's subscription ends with no take-over: one push and Me › Notifications row that open Business › Premier ([Take over billing](take-over.md#when-a-guests-year-ends-with-no-take-over)).
- **Nothing else is told.** A cancellation the payer or the owner asked for (renewal off, `cancellation_requested`), a refund and a dispute (`payment_disputed`, or our own cancel) write no notice.
- **The owner** is the place's live owner seat (`place_members`, role owner, not revoked, not expired), read when the notice is written. Stripe's emails reach only the Stripe customer, the payer; an owner who is also the payer gets the payer's notices and no outbox row.
- **No email is sent.** `premier_owner_emails` is an outbox: one row per owner notice, `emailed_at` null. Nothing drains it: Mesita's email sender (`_shared/integrations/email/email.ts`) is dormant until `EMAIL_API_KEY` and `EMAIL_FROM` are set, and no code reads this table to send.
- **Closed accounts.** A payer whose account is closed gets no row; an owner's outbox rows are deleted with the account's personal rows (`delete-history-free.ts`).

## The code

- `_shared/premier/subscription-notices.ts`: `premierNoticeOf(row, subscription)` decides from the subscription read back from Stripe (pure); `premierNoticeSender(admin)` writes through `premier_subscription_notice(row, kind, key)` and pushes the payer's row; the device-registering catch-up for both kinds.
- `_shared/premier/subscription-apply.ts` asks for the notice after the row is written (`applySubscription`), and for the end also when the row was already `canceled`. A notice that cannot be written answers 5xx, so Stripe delivers the event again; the row's rewrite is the same the second time.
- **The push** goes through the one sender (`_shared/notifications/push.ts`) behind the switch `premier_billing` ("Premier renewal failed or ended", on by default; Admin › System › Notifications). Title: the place's name; body (`_shared/notifications/push-text.ts`, en, es-MX, pt-BR): "Your Premier renewal payment didn't go through. Stripe will try again; the place keeps Premier meanwhile." and "Premier ended: the renewal payment didn't go through. The place is Standard now." The push's `data` carries the kind and the place's name only.
- **Me › Notifications** on the phone (`apps/mobile/shared/src/features/notifications/copy.ts`, `notifications.premierRenewalFailed` and `notifications.premierEnded`) reads "{place} · " and the same sentence, and opens the place.

Pinned by `_shared/premier/subscription-events.test.ts` (signed fake events through the real door: `past_due` keeps the tier, deleted drops it, one notice each, not repeated on replay or on the next retry; a cancellation the payer asked for tells nobody; an owner who pays gets no outbox row) and `tests/database/premier_failed_renewal_notice.test.sql` (one payer row and one owner row per key, none for an owner who pays).

## The harness

With the flag on in test mode and the webhook secret set ([The Stripe catalog](../pricing/stripe-catalog.md#the-test-harness)): open a Premier Checkout for a payer whose Stripe customer runs on a test clock, pay it with `4242 4242 4242 4242`, set the customer's default payment method to `pm_card_chargeCustomerFail`, and advance the clock past the period end. Read the row (`select status, tier from premier_subscriptions where place_id = …`): `past_due`, tier kept, one `premier_renewal_failed` row in `consumer_notifications`. Advance the clock past the last retry: `canceled`, `places.premier_tier` 0, one `premier_ended` row.
