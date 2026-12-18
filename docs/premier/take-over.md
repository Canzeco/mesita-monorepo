# Take over billing

A **take-over** was how a place's owner started paying a Premier a guest paid: a new subscription on the owner's card that started the day the guest's year ended. **Its door is gone** (`take_over` on the renewal doors, deleted with them in MESITA-7310), and the whole subscription path is leaving (MESITA-7304). `premier_subscriptions` is off in production and holds no row. What is still on `main`: the webhook's handling of a `scheduled` row and the offer an owner gets when a guest's year ends, both below.

## A scheduled row at the webhook

Then the webhook ([Subscription events](subscription-events.md)): the paid Checkout turns the row `scheduled` (Stripe `trialing`) and makes sure the payer's renewal is off. At the period end the payer's subscription ends (`canceled`) and the owner's turns `active`, the payer's row retired first in the same transaction, in either event order. A first charge that fails is `past_due` and keeps the tier through Stripe's retries.

## When a guest's year ends with no take-over

An owner may not have asked for a take-over, or asked too late. So when a guest's subscription on a claimed place ends, the owner is offered the place once:

- **When.** The row turns `canceled` (`customer.subscription.deleted`, or any later event read back as ended), whatever ended it: renewal off, the retries ran out, a refund or a dispute. The place drops to Standard in the same transaction.
- **Who.** The place's live owner when the row ends, only when not the payer. Nothing for an unclaimed place (`no_owner`), an owner who paid (`owner_paid`), or a place that still holds a `scheduled`, `active` or `past_due` row (`take_over_scheduled`).
- **Once.** `premier_take_over_notice(row)` (SQL, service role only) writes one Me › Notifications row of kind `premier_take_over`, keyed `<row id>:premier_take_over` (partial unique index `consumer_notifications_premier_take_over_key`). Payload: `key`, `subscription_id`, `place_id`, `place_name`, `place_photo_url`, `tier`, `ended_at`, `livemode`.
- **The push** goes through the one sender (`_shared/notifications/push.ts`) behind the switch `premier_billing` (on by default). Title: the place's name; body (`push-text.ts` `premier.take_over`): "The Premier a guest paid for here ended; the place is Standard now. Subscribe to keep it Premier." `data` carries the kind and the place's name only. A device that registers later is offered it (`premierTakeOverCatchUp` in `consumer-push-register`).
- **The link.** The Me › Notifications row (`notifications.premierTakeOver`) opens Business › Premier on the web (`business.mesita.ai/places/<id>/premier`) in the in-app sheet, where the owner subscribes through `business-premier-start`. The phone's own Premier page does not sell a subscription.
- A failure to write the row answers 5xx; Stripe delivers the event again. The code is `premierTakeOverSender` (`_shared/premier/subscription-notices.ts`), called by `applySubscription` after the row is written.

Pinned by `_shared/premier/subscription-events.test.ts` (one offer per ended subscription; take-over ordering), `cron-premier-sync/lapsed.test.ts` and `tests/database/premier_take_over_notice.test.sql`.
