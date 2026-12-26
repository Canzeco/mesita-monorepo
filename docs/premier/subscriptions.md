# Premier subscriptions

**There are none. Premier is only ever a one-time purchase, on every door, and it never renews by itself** (Pato, 2026-12-19: "Premier is never a subscription. It's just a one time purchase. … You never renew it."). One payment buys [one year](purchases.md); when it ends, Premier ends unless somebody buys another year. Never build a Premier subscription again without a new ruling from Pato.

It was built twice and never sold. The second time, a yearly subscription in Mesita Business was live for a few hours on 2026-12-19 (MESITA-7478), nobody subscribed, and it was removed the same day (MESITA-7484). Its empty table `premier_subscriptions` was dropped after it (MESITA-7485).

## The first build

Premier was once built to be a yearly Stripe subscription, one per place, behind the `premier_subscriptions` flag. It never sold: production kept the flag off and no subscription row was ever written. Premier is sold only as [one-time years](purchases.md), and the subscription path was removed in steps under MESITA-7304. The doors, the renewal toggles, the reminder, the views, the Customer Portal and the operator tools went first (MESITA-7310, MESITA-7311), then the add's subscription mode (MESITA-7312), the claim-gated Upgrade and the flag itself (MESITA-7313), and last the webhook handlers, the sync net, the failure and take-over notices and the account close's renewal stop (MESITA-7314, MESITA-7315), then the schema (MESITA-7317).

## The schema is gone

The last step dropped it (MESITA-7317): the tables `premier_subscriptions`, `premier_owner_emails` and `premier_renewal_reminders`, the SQL functions `premier_active`, `premier_subscription_sync`, `premier_subscription_mark_duplicate`, `premier_subscription_notice`, `premier_subscription_set_override`, `premier_take_over_notice` and `premier_renewal_remind`, and the trigger that wrote the Upgrade funnel's `upgrade_paid`. `place_premier_recompute` now reads only the one-time years (`premier_manual_tier`). None held a row. The `plan_mode` and `stripe_subscription_id` columns of `place_creation_payments` stay, always `pack` and null.

Stripe's `customer.subscription.*` and `invoice.*` events reaching Mesita's own webhook answer 200 `ignored: unhandled` (a Commerce debt's events are routed first and are unaffected). The Premier notification kinds, their push texts and the `premier_renewal_reminder` and `premier_billing` switches are removed from the server, the admin console and the guest app (MESITA-7320); the four kinds then left `consumer_notifications_kind_check`, with their idempotency index `consumer_notifications_premier_notice_key`; no row ever held one (MESITA-7885).

## Other invoices keep being collected

Stripe's cancel (`DELETE subscriptions/{id}`) stops automatic collection of **every** finalized invoice of the customer, not just that subscription's. One user is one Stripe customer, and Mesita One's subscription shares it, so every Mesita One cancel (`_shared/consumers/guest-plan.ts`) is followed by `resumeOtherCollection` (`_shared/premier/keep-collection.ts`): each open invoice of that customer whose subscription is another one still `active`, `past_due` or `trialing`, with `auto_advance` off, gets `auto_advance=true`; nothing else. A failure is logged `collection_resume_failed` and never undoes the cancel. Nothing in Mesita turns `auto_advance` off on purpose.
