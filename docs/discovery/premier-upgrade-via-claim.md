# Upgrade through the claim

Pricing plan step 4 (MESITA-6467): after a place exists, changing its tier requires claiming it. Upgrade on an unclaimed place starts the claim and, once it is verified, continues into tier selection and payment on one flow; Upgrade on a place someone else owns says it is managed by its owner and offers nothing to buy. Renewal control: the payer before a claim, the owner after ([Premier renewal control](premier-renewal-control.md)).

## The press

**`consumer-premier-upgrade-start`** (`_shared/premier/upgrade-start.ts`), body `{place_id}`, is the Upgrade press. It answers `{ok: true, next, flow_id}`: `next` `tier` when the caller owns the place, `claim` when nobody does; 403 `place_managed_by_owner` (no flow) when someone else does, an editor of that owner's place included. With the `premier_subscriptions` flag off, an unclaimed place answers `tier`: the one-time years are still sold to any signed-in sponsor ([Premier purchases](premier-purchases.md)), so nothing changes until the flag goes on. The flow is minted with `upgrade_started`; a write that fails answers `flow_id: null` and the upgrade goes on untracked.

## The way through

On the phone: the Upgrade page calls the start on a tier press with no flow; `claim` opens the Business side's claim (`/business/claim/<id>?flow=<flow_id>`); the call (`business-place-code-call`) and the hand check (`business-verification-request`) carry `flow_id`; the verified panel's **Choose a plan** opens `/place/<id>/upgrade?flow=<flow_id>`, whose press starts the Checkout with that `flow_id`. In the Business Console, `/claim/<id>?flow=` does the same and continues to the place's Premier page (`/places/<id>/premier?flow=`, `business-premier-start` with `flow_id`); an owner who opens a claim link with a flow lands there directly. The feed banner's Business claim link carries no flow until C14, so its flows are not tracked.

## The funnel

`funnel_events`, funnel `upgrade`, ([The add funnel](../create-enrich-edit/add-funnel.md) has the table and its one writer). One row per flow per step:

| Step | Written by | When |
|---|---|---|
| `upgrade_started` | `consumer-premier-upgrade-start` | the flow is minted for the caller on the place (`next` tier or claim) |
| `claim_started` | `business-place-code-call` (answer `calling`), `business-verification-request` (answer `pending`) | the body named the flow |
| `claim_verified` | `business-place-code-check` (`verified`), `business-verification-decide` (approve as owner) | `upgrade_claim_verified(user, place)`: the user holds the live owner seat, and their newest flow on the place with `claim_started` and no `claim_verified` gets it; none, nothing is written |
| `checkout_started` | the subscription start (either door) | the Checkout opened on a reservation that kept the flow |
| `upgrade_paid` | the trigger `premier_subscriptions_upgrade_paid` | the reservation moved from `pending_checkout` or `unknown` to `active`, whichever runner moved it (the webhook or the cron net); a failed step never fails the move |

A flow is accepted only when it was minted for the same signed-in user on the same place: `upgrade_flow_check(flow, user, place)` answers `ok`, `not_yours`, `unknown_flow` or `wrong_place`, and `upgrade_funnel_step` writes nothing unless it is `ok`. A claim with no flow writes no row. A refused or failed step is logged and never fails the claim or the payment. All three SQL functions are service-role only. Pinned by `tests/database/upgrade_funnel.test.sql`, `_shared/premier/upgrade-funnel.test.ts` and `subscription-checkout.test.ts`.

## The doors

The subscription start refuses everyone but the live owner: 403 `claim_required` when nobody owns the place, `owner_only` for an editor, `place_managed_by_owner` for anyone else, before any row or Stripe call ([Premier subscriptions](premier-subscriptions.md#the-doors), step 3). The body's `flow_id` is kept on the reservation (`premier_subscriptions.funnel_flow_id`) only when `upgrade_flow_check` answers `ok`; otherwise it is logged `flow_refused` and the sale goes on untracked.
