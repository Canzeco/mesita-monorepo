# The renewal reminder

Seven days before a [Premier subscription](subscriptions.md)'s year renews, whoever controls its renewal is told once, with the date and the price, so nobody is charged a year by surprise. The reminder is a Me › Notifications row and a push, written once per period end. **Behind the `premier_subscriptions` flag, off in production**: with it off the cron reads nothing, and no subscription row exists anyway. The work is `_shared/premier/renewal-reminder.ts`; the door is the internal Edge Function `cron-premier-renewal-reminders`.

## Who is told

The same rule as [Renewal control](renewal-control.md): control is read at the moment of the run, never stored.

| The place | Who gets the reminder |
|---|---|
| nobody owns it | the payer (the guest whose card pays) |
| a verified owner | the owner, whoever pays |
| a scheduled take-over | its payer, role `payer`, so the tap opens Me › Plan, where its toggle cancels it |

Owners are guests too (`place_members.consumer_id`), so both get the same Me › Notifications row and push on the phone. Stripe's own upcoming-renewal email reaches only Stripe's customer, the payer; turning it on is a Stripe dashboard setting (7 days), not code.

**No email.** The reminder is a Me › Notifications row and a push only; no Mesita email goes to the owner.

## One run

pg_cron job `remind-premier-renewals`, daily at 16:00 UTC (10:00 in Mexico City), calls the Edge Function with the vault's scheduler key (`requireInternalRequest`). Kill switch: `select cron.unschedule('remind-premier-renewals');`.

Before the reminders, the same run sweeps take-overs ([Cancel a take-over](take-over.md#cancel-a-take-over)): a `scheduled` row whose payer no longer holds the place's live owner seat is cancelled at Stripe. The answer adds `take_overs: {checked, canceled, failed}`; a failed one makes the run answer 500 too.

1. **Off or unkeyed.** Flag off: `{skipped: "flag_off"}`. No Premier Stripe key: `{skipped: "no_stripe_key"}`.
2. **The rows due.** `premier_subscriptions` in status `active` or `scheduled`, renewal on (`cancel_at_period_end` false), this Stripe mode (`livemode`), `current_period_end` after now and at most seven days out, oldest first, up to `limit` (default 200, max 500). A `scheduled` row is an owner's take-over: its `current_period_end` is its first charge, and it is reminded so its payer can still cancel it. `past_due` and renewal-off rows are never reminded. The window is the whole seven days, so a run that failed or a row that turned on late is still reminded once on a later day.
3. **Already reminded** for this period end: skipped before any Stripe call.
4. **Stripe agrees.** The subscription is read back (`GET subscriptions/{id}`). Only while Stripe also says the row's status (`active`, or `trialing` for `scheduled`), renewing, with the same period end does a reminder go out; anything else is [the sync net](sync-net.md)'s to fix, and a later run sees it.
5. **The price** is what Stripe will charge: the first item's `unit_amount` × `quantity`, in its currency. A line Stripe does not price reads Admin › Payments's yearly price for the tier, in US$.
6. **The write, then the push.** `premier_renewal_remind` (SQL, service role only; `active` or `scheduled` rows) writes, in one transaction, the `premier_renewal_reminders` row first (unique on `subscription_id`, `current_period_end`) and then the recipient's `consumer_notifications` row of kind `premier_renewal`, and answers the notification's id. A second run, or two runs at once, hit the unique key: the function answers null and nothing is pushed. Only then the push, through the one sender (`_shared/notifications/push.ts`), which claims each row once.

The answer is `{ok, due, sent, already, stripe_differs, no_recipient, failed}`. A failed row is logged, nothing was written for it, and the run answers 500 so the cron log shows it; the next run tries it again.

## The row and the push

`premier_renewal_reminders`: `subscription_id` (cascade with the subscription), `current_period_end`, `role` (`payer` or `owner`), `notification_id` (set null when the notification goes), `created_at`. EF-only (RLS, no policy). It has no foreign key to `consumers`, so closing an account deletes the notification and keeps the row that says the reminder went out.

The notification's payload: `key` = the subscription id, `subscription_id`, `place_id`, `place_name`, `place_photo_url`, `tier`, `renews_at`, `amount_cents`, `currency`, `role`.

The push: switch `premier_renewal_reminder` ("Premier renews in seven days", on by default, Admin › Notifications). Title: the place's name, "Mesita" when it has none. Body: `push-text.ts` `premier.renews` in the device's language, "Your Premier renews on Jun 1, 2027 for US$200." (`{tier}` is the plan's name, `TIER_NAME`: Premier, or Max for a year of the retired Max; the day is written in UTC, the amount is `moneyLabel`'s). `data` carries the kind and the role only, never an amount, an id or a link. A device that registers later is offered the row again within 24 hours (`premierRenewalCatchUp` in `consumer-push-register`).

## On the phone

Me › Notifications reads the row (`apps/mobile/shared/src/features/notifications/copy.ts`, `notifications.premierRenews`) as "{place} · Your Premier Pro renews on Jun 1, 2027 for US$200." in en, es-MX and pt-BR: its own catalog still says "Premier {tier}" with Pro or Max, so it does not yet match the push. Tapping it opens the renewal toggle: Me › Plan for the payer, the place's Premier page (`/business/place/[placeId]/premier`) for the owner. The guest web has no Notifications list, so there is nothing to match there.

## Tests

`renewal-reminder.test.ts` (one push on the first run, none on the second, one of two runs at once, the owner after a claim, flag off, Stripe disagreeing, a scheduled take-over once to its payer) and `tests/database/premier_renewal_reminder.test.sql` (the writer's unique key, nothing for renewal off or another period end, a scheduled take-over once, grants).
