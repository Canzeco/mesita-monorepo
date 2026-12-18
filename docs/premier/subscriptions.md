# Premier subscriptions

Premier was once built to be a yearly Stripe subscription, one per place, behind the `premier_subscriptions` flag. It never sold: production kept the flag off and the table holds no row. Premier is sold only as [one-time years](purchases.md), and the subscription path is removed in steps under MESITA-7304. **No code reads or writes a subscription any more.** The doors, the renewal toggles, the reminder, the views, the Customer Portal and the operator tools went first (MESITA-7310, MESITA-7311), then the add's subscription mode (MESITA-7312), the claim-gated Upgrade and the flag itself (MESITA-7313), and last the webhook handlers, the sync net, the failure and take-over notices and the account close's renewal stop (MESITA-7314).

## What is still in the database

Until the schema drop (the last step of MESITA-7304), the database keeps the subscription schema, unused:

- `public.premier_subscriptions`, EF-only (RLS on, no policy), and its readers `premier_active(place_id)` and the subscription leg of `place_premier_recompute`. With no row, a place's level comes only from its one-time years (`place_manual_premier`).
- The SQL writers `premier_subscription_sync`, `premier_subscription_mark_duplicate`, `premier_subscription_notice` and `premier_take_over_notice`, which no Edge Function calls.
- `premier_owner_emails`, the outbox the failure notice filled; nothing writes or drains it.
- `delete-history-free.ts` still lists `premier_subscriptions` in `HISTORY` (and `premier_owner_emails` in `PERSONAL`), so a close counts and clears them. A closed guest's Stripe customer is no longer kept for a running subscription: the close deletes it at once (MESITA-7315).

Stripe's `customer.subscription.*` and `invoice.*` events reaching Mesita's own webhook answer 200 `ignored: unhandled` (a Commerce debt's events are routed first and are unaffected).

## Other invoices keep being collected

Stripe's cancel (`DELETE subscriptions/{id}`) stops automatic collection of **every** finalized invoice of the customer, not just that subscription's. One user is one Stripe customer, and Mesita One's subscription shares it, so every Mesita One cancel (`_shared/consumers/guest-plan.ts`) is followed by `resumeOtherCollection` (`_shared/premier/keep-collection.ts`): each open invoice of that customer whose subscription is another one still `active`, `past_due` or `trialing`, with `auto_advance` off, gets `auto_advance=true`; nothing else. A failure is logged `collection_resume_failed` and never undoes the cancel. Nothing in Mesita turns `auto_advance` off on purpose.
