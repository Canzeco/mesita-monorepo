# Premier subscriptions

Premier bought in **Mesita Business** is a yearly Stripe subscription on Mesita's own account (MESITA-7478, Pato 2026-12-19: "if you pay it from guest app … one-time purchase, no subscription, from business app is actually a subscription"). Bought in the guest app it stays a [one-time year](purchases.md). Same price, US$200 a year from Admin › Pricing, card only, behind `genesis_premier_plans`.

## One rule

A paid invoice adds a year to the same paid days a one-time year uses: `premier_add_days(place, 1, 365 or 366, 'purchase', payer, 'subscription-invoice:<invoice id>')`. The level, the ranking and the Upgrades table read those days and know nothing of the subscription. The request id makes each invoice count once, whoever reads it and however often. A year whose period covers a leap day adds 366 days, so no day is left uncovered before the next charge.

`premier_subscriptions` mirrors Stripe, one row per subscription: `place_id`, `consumer_id` (the owner whose card pays), `status` (`open` a Checkout not paid · `active` · `past_due` · `ended` · `expired` a Checkout never paid), `amount_cents`, `current_period_end`, `cancel_at_period_end`, `stop_reason` (`owner` · `owner_changed` · `place_off`), `invoice_url`, `last_invoice_id`, `refusal_code`, `synced_at`. One live row (open, active, past_due) per place and Stripe mode. EF-only. Its one writer is `_shared/premier/premier-subscription.ts`.

## Subscribing

`business-premier-start` (Google sign-in only), body `{place_id, tier: 1, return_url}`, never a price. Only the place's **owner seat** may start: an editor, a super-admin or an account with no seat gets 403 `owner_only` before any row or Stripe call, because the card that pays is the owner's. The place's own refusals are the one-time year's (`archived`, `unlisted`, `downgrade`), except `cap_reached`: a subscription never queues past the cap. A place that is already subscribed answers `subscribed`; the owner's own open Checkout is resumed; someone else's open Checkout, one-time or not, answers 409 `in_progress`.

The Checkout is in mode `subscription`, one line with `recurring.interval = year`, the metadata `mesita_kind: premier_subscription` and the row's id on the Session and on the Subscription.

**A place with paid days left starts with a trial** to the day they end (`firstChargeAt`), so no day is paid twice: the card is first charged then, and the answer carries `first_charge_at`. Under Stripe's 48-hour minimum the card is charged today; the trial is never longer than Stripe's 730 days.

**No referral code.** A code is the one-time year's ([Referrals](../referrals/README.md)); the Business Premier page has no code field.

## One step for every runner

`syncSubscription` reads Stripe and settles the row. Three runners call it, and no payload is ever trusted:

- the Premier page's read (`business-premier-get`), when the row is open, past due, just back from Checkout or not read in the last 10 minutes;
- Stripe's webhook for Mesita's own account (`webhook-stripe-platform-event`): the subscription's Checkout events, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated` and `customer.subscription.deleted` only name the row; a subscription that is not Premier's answers `ignored: not_mesita`;
- `cron-premier-sync` (every 5 minutes): every live row not read for 6 hours, past its period's end, past due, or open for more than 2 minutes.

The step adds the year of every paid invoice not added yet (a trial's US$0 invoice adds nothing), stores the next charge, and for a failed renewal stores Stripe's hosted invoice page.

## What happens when

- **A renewal fails.** Stripe retries on its own schedule. The row reads `past_due`, the page says the payment failed and the owner who pays gets **Pay now** (Stripe's page). Nothing is added, so Premier ends when the paid days end. Paid late, the invoice adds a full year from that day. When Stripe gives up, the row is `ended` and the place can be sold Premier again.
- **The owner cancels.** `business-premier-renewal` `{place_id, renew: false}` sets `cancel_at_period_end` (never Stripe's DELETE, below). Nothing is refunded and nothing is charged again; Premier stays until the paid days end. `renew: true` turns it back on while Stripe is still collecting. Only the owner whose card pays may change it; anyone else gets 403 `owner_only`.
- **A guest buys a one-time year for a subscribed place.** Refused `subscribed` ("This place already renews Premier by itself"), on every guest door, and the guest's read marks the plan unavailable with that code. Once renewal is off, guests may buy again, and the year queues after the paid days.
- **The place changes owner** (a move to another organization, a transfer, the payer's account closed). The paid days belong to the place and stay. The step sees that the payer no longer holds the place's owner seat and turns renewal off (`stop_reason: owner_changed`), so the old owner is never charged for a place they no longer own. The new owner subscribes with their own card; with paid days left, their first charge is the day those end. A move needs no Stripe call of its own.
- **The place is Disabled or archived.** Renewal is turned off (`place_off`).
- **A paid invoice the place refuses** (it changed while Stripe charged) adds nothing, is logged `refund_needed` with `refusal_code` on the row, and renewal is turned off. Pato refunds it in the Stripe dashboard, as for a one-time year.

A failed check of the seats or the place stops nothing: renewal is never turned off on a guess.

## Stripe's side

Receipts and failed-payment emails are Stripe's own (Dashboard › Billing settings). The webhook endpoint on Mesita's account must send `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated` and `customer.subscription.deleted` for a renewal to land within seconds; without them the cron lands it within 5 minutes of the period's end.

## Other invoices keep being collected

Stripe's cancel (`DELETE subscriptions/{id}`) stops automatic collection of **every** finalized invoice of the customer, not just that subscription's. One user is one Stripe customer, and Mesita One's subscription shares it. So Premier only ever sets `cancel_at_period_end`, and every Mesita One cancel (`_shared/consumers/guest-plan.ts`) is followed by `resumeOtherCollection` (`_shared/premier/keep-collection.ts`): each open invoice of that customer whose subscription is another one still `active`, `past_due` or `trialing`, with `auto_advance` off, gets `auto_advance=true`; nothing else. A failure is logged `collection_resume_failed` and never undoes the cancel.

## The earlier build

A first subscription path, behind a `premier_subscriptions` flag, never sold and was removed under MESITA-7304 after Pato ruled subscriptions out on 2026-12-11; its tables and SQL functions were dropped (MESITA-7317). Today's is smaller on purpose: one table, no SQL of its own, no reminders, no Customer Portal, and the level still has one source.
