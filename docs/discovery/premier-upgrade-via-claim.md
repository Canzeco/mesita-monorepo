# Upgrade through the claim

After a place exists, changing its tier requires claiming it. Behind the `premier_subscriptions` flag, off in production: off, an unclaimed place's Upgrade still sells a one-time year to any signed-in guest, and only Home's door goes through the claim. Upgrade on an unclaimed place starts the claim and, once it is verified, continues into tier selection and payment on one flow; Upgrade on a place someone else owns says it is managed by its owner and offers nothing to buy. Renewal control: the payer before a claim, the owner after ([Premier renewal control](premier-renewal-control.md)).

## The press

**`consumer-premier-upgrade-start`** (`_shared/premier/upgrade-start.ts`), body `{place_id}`, is the Upgrade press. It answers `{ok: true, next, flow_id}`: `next` `tier` when the caller owns the place, `claim` when nobody does; 403 `place_managed_by_owner` (no flow) when someone else does, an editor of that owner's place included. With the `premier_subscriptions` flag off, an unclaimed place answers `tier`: the one-time years are still sold to any signed-in sponsor ([Premier purchases](premier-purchases.md)), so the claim is not required there. The flow is minted with `upgrade_started`; a write that fails answers `flow_id: null` and the upgrade goes on untracked.

## The way through

On the phone: the Upgrade page calls the start on a tier press with no flow; `claim` opens the Business side's claim (`/business/claim/<id>?flow=<flow_id>`); the call (`business-place-code-call`) and the hand check (`business-verification-request`) carry `flow_id`; the verified panel's **Choose a plan** opens `/place/<id>/upgrade?flow=<flow_id>`, whose press starts the Checkout with that `flow_id`. In the Business Console, `/claim/<id>?flow=` does the same and continues to the place's Premier page (`/places/<id>/premier?flow=`, `business-premier-start` with `flow_id`); an owner who opens a claim link with a flow lands there directly.

From Home: the Add a place card's **Upgrade your place** opens Find your place (`/place/upgrade`); a tap on a place calls the start at once (`openPlaceUpgrade`, `features/place/upgrade-door.ts`), so the flow is minted at the banner press. `claim` opens `/business/claim/<id>?flow=<flow_id>`; `tier` reads the plans (`consumer-premier-refill-get`): owner `you` opens `/place/<id>/upgrade?flow=<flow_id>`, anyone else (an unclaimed place while the `premier_subscriptions` flag is off, which answers `tier`) opens the claim with the flow, so Home's door is claim first with the flag on or off; a failed plans read opens the Upgrade page, which decides again. `place_managed_by_owner` and the other refusals read their `upgrade.refused.*` line under the row. Banner flows reach `funnel_events` like any other: `upgrade_started` here, `claim_started` and on from the claim.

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

## In Admin

Admin › Pricing › **Add and upgrade funnels** reads this funnel and the add funnel through `admin-pricing-funnel`, super-admins only (anyone else 403, nothing read), counted on every load from the raw rows:

- **By flow, 30 days.** Of the flows whose first step (`add_started`, `upgrade_started`) is in the last 30 days, how many reached each step, and that as a share of those started. A flow started earlier is left out, its later steps too. Paged by id past PostgREST's 1,000 rows; past 50,000 the counts are a floor (`capped`).
- **Waiting at the claim.** Those upgrade flows with `claim_started` and no `claim_verified`, longest waiting first (at most 100 listed, all counted): the place (opening in the Business app), when the claim started and how long it has waited.
- **Failed webhook events.** `stripe_platform_events` rows with an `error_code` received in the same 30 days, newest first (at most 100 listed, all counted), with their ids from `error_detail`. A row whose detail names a `row_id` offers **Resync row**, the fix line ([Premier operator actions](premier-operator-actions.md)), audited like every `admin-premier-ops` action.

Each of the two halves fails alone: a failed read answers `null` and the card says so while the other half still shows. With the `premier_subscriptions` flag off, the upgrade rows and the error-coded events are simply few or none.

## The doors

The subscription start refuses everyone but the live owner: 403 `claim_required` when nobody owns the place, `owner_only` for an editor, `place_managed_by_owner` for anyone else, before any row or Stripe call ([Premier subscriptions](premier-subscriptions.md#the-doors), step 3). The body's `flow_id` is kept on the reservation (`premier_subscriptions.funnel_flow_id`) only when `upgrade_flow_check` answers `ok`; otherwise it is logged `flow_refused` and the sale goes on untracked.
