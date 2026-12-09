# Premier renewal control

Who turns a [Premier subscription](premier-subscriptions.md)'s renewal on or off, and how a place's owner takes billing over from a guest who pays (pricing plan step 5, MESITA-6468). Behind the `premier_subscriptions` flag (off): with it off both doors answer 404 `not_available` and nothing changes. The work is `_shared/premier/renewal-control.ts`; the webhook side is [Premier subscription events](premier-subscription-events.md).

## Who controls renewal

Control is read, never stored: the place's live owner seat (`place_members`, role owner, not revoked, not expired) decides it at the moment the toggle is pressed.

| The place | Who may turn renewal on or off |
|---|---|
| nobody owns it | the payer (the guest whose card pays) |
| a verified owner | the owner: off whoever pays, on only for the owner's own card |

- **A claim** takes the toggle from the payer at once: the payer is refused 403 `place_managed_by_owner` (the app shows "Managed by the owner"). The payer's subscription keeps running to its period end: Stripe cannot move a subscription to another customer, and there is no mid-period cancellation or refund.
- **A guest's card is never re-armed by the owner** (MESITA-6473): the owner turns a guest-paid renewal off, but `renewal_on` on it is refused 403 `not_payer`. Mesita never re-arms a guest's card on someone else's word; the owner takes billing over instead (below). The owner who pays turns their own back on.
- **A revoked claim** gives the toggle back to the payer.
- **The payer becomes the owner:** nothing is cancelled; control is simply theirs, and a take-over is refused 409 `take_over_not_needed`.
- Anyone else on an unclaimed place: 403 `payer_only`.

## The doors

- `consumer-premier-renewal`: the guest app. The payer, or an owner signed in on the phone.
- `business-premier-renewal`: the Business Console (Google sign-in).

Both take `{place_id, action, tier?, return_url?}` and run `handleRenewal`.

| Action | What it does |
|---|---|
| `renewal_off`, `renewal_on` | on the place's paid row (`active` or `past_due`): Stripe's `cancel_at_period_end` first, then the row from Stripe's answer (`premier_subscription_sync`, the one writer). Answers `{ok, renews, status, current_period_end}`. Turning renewal back on is refused 409 `take_over_scheduled` while the owner's take-over is open or scheduled (two subscriptions would bill the same year), then 403 `not_payer` when the caller is the owner and not the payer. |
| `take_over` | the owner takes billing over (below). `tier` 1 Pro or 2 Max, `return_url` a Mesita address. Answers `{ok, url, mode: "subscription", flow_id, expires_at, starts_at, resumed?}`. |

A place with no paid row answers 404 `no_subscription`; a missing Stripe key 503 `not_configured`; a Stripe failure on the toggle 503 `stripe_unavailable`.

## Take over billing

The owner pays from the day the payer's year ends:

1. **Checks.** The place (`not_found`, `archived`, `unlisted`); only the live owner (`claim_required`, `owner_only`, `place_managed_by_owner`, as the subscription start); a paid row of someone else; no take-over already `scheduled` (409 `take_over_scheduled`); the payer's period end at least 49 hours away (Stripe's 48-hour trial minimum, plus room for the Checkout to be paid), else 409 `take_over_too_late`.
2. **An open take-over.** The same owner's Checkout for the same tier is answered again (`resumed`); any other is closed at Stripe and its row deleted. One already paid is the webhook's: 409 `take_over_scheduled`.
3. **The payer's renewal off**, at Stripe then on the row, before anything is opened.
4. **The reservation**: a `pending_scheduled` row for the owner (its own one-per-place index, not counted by `premier_active`). A second at once: 409 `in_progress`.
5. **The Checkout**: the subscription Checkout of the [doors](premier-subscriptions.md#the-doors) (the stored yearly Price or `price_data`, card only, `Idempotency-Key` = the row id) with `subscription_data.trial_end` = the payer's period end, so the card is taken now and billing starts on that date. Its metadata adds `take_over_of` = the payer's row. A Stripe refusal deletes the row (502 `checkout_create_failed`, `retryable` false); a timeout leaves it for the cron net, which settles `pending_scheduled` rows by their expiry (502, `retryable` true).

Then the webhook ([Premier subscription events](premier-subscription-events.md)): the paid Checkout turns the row `scheduled` (Stripe `trialing`) and makes sure the payer's renewal is off; on the period end the payer's subscription ends (`canceled`) and the owner's turns `active`, the payer's row retired first in the same transaction, in either order. A first charge that fails is `past_due` and keeps the tier through Stripe's retries.

No mid-period change: an owner who wants Max picks Max in the take-over Checkout, from the period end. Pro to Max on the running subscription is offered only to an owner who also pays it (403 `owner_only` otherwise, [the doors](premier-subscriptions.md#the-doors)).

## Not yet

- **Under 48 hours.** The plan pushes the owner a link to a normal subscription Checkout when the payer's subscription ends (`customer.subscription.deleted`), the place Standard until the owner pays. Not built: it needs a new Me › Notifications kind and push switch; until then the owner turns renewal off and subscribes once the year ends.
- **Take over billing on screen.** The toggles are on screen ([Premier subscription views](premier-subscription-views.md), MESITA-6473: Business › Premier's Renew every year switch, the phone's Turn off renewal, Me › Plan's toggle and "Managed by the owner"), all through these two doors. No page offers `take_over` yet.

Pinned by `_shared/premier/renewal-control.test.ts` (the payer's toggle refused after a claim and back after a revoke, the owner's toggle, `not_payer` on a guest's card with nothing sent to Stripe, the take-over Checkout, the refusals) and `_shared/premier/subscription-events.test.ts` (a paid take-over lands `scheduled`, the payer's renewal goes off, either end order retires the payer first).
