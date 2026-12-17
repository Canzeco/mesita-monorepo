# Renewal control

Renewal control decides who may turn a [Premier subscription](subscriptions.md)'s yearly renewal on or off. Before a claim, the payer (the guest whose card pays) steers it; after a claim, the owner does, with two guards: the cardholder can always stop their own card, and the owner can never re-arm a guest's card. Control is read from the place's live owner seat at the moment of the press, never stored. **Behind the `premier_subscriptions` flag, off in production**: off, both doors answer 404 `not_available`. The code is `_shared/premier/renewal-control.ts` (the doors' `handleRenewal` and the toggle), beside `renewal-core.ts` (the deps, the answers, `liveOwnerOf`, `writeRenewal`) and `renewal-unpaid.ts` (a first year never paid); the owner's way to start paying instead is [Take over billing](take-over.md).

## Who controls renewal

The live owner seat is a `place_members` row with role owner, not revoked, not expired.

| The place | Who may turn renewal on or off |
|---|---|
| nobody owns it | the payer |
| a verified owner | off: the owner, and always the payer; on: only for the owner's own card |

- **The cardholder can always stop their card.** `renewal_off` from the row's payer is never refused, claim or no claim (a consumer-law and chargeback guard).
- **A claim takes `renewal_on` from the payer** at once: 403 `place_managed_by_owner` (the app shows "Managed by the owner" beside **Turn off renewal** while it still renews). The payer's subscription runs to its period end: Stripe cannot move a subscription to another customer, and there is no mid-period cancellation or refund.
- **The owner never re-arms a guest's card.** The owner may turn a guest-paid renewal off, but `renewal_on` on it is refused 403 `not_payer`. The owner takes billing over instead. An owner who pays turns their own back on.
- **A revoked claim** gives the toggle back to the payer.
- **The payer becomes the owner**: nothing is cancelled; control is simply theirs, and a take-over is refused 409 `take_over_not_needed`.
- Anyone else on an unclaimed place: 403 `payer_only`.

## The doors

- `consumer-premier-renewal`: the guest app (the payer, or an owner signed in on the phone).
- `business-premier-renewal`: the Business Console (Google sign-in).

Both take `{place_id, action, tier?, return_url?}` and run `handleRenewal`.

| Action | What it does |
|---|---|
| `renewal_off`, `renewal_on` | on the place's paid row (`active` or `past_due`): Stripe's `cancel_at_period_end` first, then the row from Stripe's answer (`premier_subscription_sync`). Answers `{ok, renews, status, current_period_end}`. `renewal_on` is refused 409 `take_over_scheduled` while a take-over is open or scheduled (two subscriptions would bill the same year), then 403 `not_payer` for an owner who does not pay. `renewal_off` on a row that never paid anything cancels it now ([A first charge that failed](take-over.md#a-first-charge-that-failed)). |
| `renewal_off` by a take-over's payer | cancels the take-over before it bills ([Cancel a take-over](take-over.md#cancel-a-take-over)); answers `{ok, renews: false, status: "canceled", current_period_end, subscription_id, take_over: true}` |
| `take_over` | the owner takes billing over: `tier` 1 (2, the retired Max, answers 400 `tier_retired`), `return_url` a Mesita address. Answers `{ok, url, mode: "subscription", flow_id, expires_at, starts_at, resumed?}` ([Take over billing](take-over.md)) |

A place with no paid row answers 404 `no_subscription`; a missing Stripe key 503 `not_configured`; a Stripe failure on the toggle 503 `stripe_unavailable`.

The toggles on screen ([Subscription views](subscription-views.md)) are Business › Premier's **Renew every year** switch, the phone Business side's **Turn off renewal**, and Me › Plan's toggle with "Managed by the owner", all through these two doors. No page offers `take_over`.

## Other invoices keep being collected

Stripe's cancel (`DELETE subscriptions/{id}`) stops automatic collection of **every** finalized invoice of the customer, not just that subscription's. One user is one Stripe customer across places, so cancelling Premier on place A would stop the retries of place B's failing renewal. So every Premier cancel (a take-over in its trial, an unpaid first year, a refund, a dispute, a duplicate, an add-a-place refund) is followed by `resumeOtherCollection` (`_shared/premier/keep-collection.ts`): each open invoice of that customer whose subscription is another one still `active`, `past_due` or `trialing`, with `auto_advance` off, gets `auto_advance=true`; nothing else. A press that finds the take-over already cancelled at Stripe (a lost answer) resumes too. A failure is logged `collection_resume_failed` and never undoes the cancel; the webhook answers 5xx and Stripe redelivers. Nothing in Mesita turns `auto_advance` off on purpose.

Pinned by `_shared/premier/renewal-control.test.ts` (the payer's toggle refused after a claim and back after a revoke, the owner's toggle, `not_payer` with nothing sent to Stripe, the take-over and its cancel, failed first charges, other invoices resumed but never an `unpaid` one or another customer's) and `subscription-manage.test.ts` (`can_toggle`).
