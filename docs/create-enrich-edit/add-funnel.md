# F. The add funnel

Every add of a place leaves raw steps in `funnel_events` (MESITA-6390): one row per flow per step, written by the Edge Function that runs the step, never by a client. Pricing plan, first batch (Pato, 2026-12-08): before paid adds go live, four weeks of **places added per week** are counted as the baseline the 50% alarm compares against. Analytics are computed, never stored (Rules §2): nothing counts on write.

## The table

`funnel_events(funnel, flow_id, user_id, place_id, door, step, created_at)`, unique `(funnel, flow_id, step)`. `funnel` is `add` or `upgrade`; the upgrade's five steps (upgrade_started, claim_started, claim_verified, checkout_started, upgrade_paid) and their writers are [Upgrade through the claim](../discovery/premier-upgrade-via-claim.md) (MESITA-6467), each held by its own CHECK. A **flow** is one add, minted by an Edge Function (a random uuid) for one signed-in user. `door` says who added: `consumer` (the phone's Add a place) or `business` (Business › Add and claim). `place_id` has no foreign key, so the history outlives a place, as `place_open_events`. EF-only (RLS on, no policy, client roles hold nothing); the reset wipes it; closing an account nulls `user_id` (`NULLED` in `delete-history-free.ts`).

The one writer is the SQL function `funnel_step(funnel, flow_id, user_id, step, place_id, door)`, answering `{ok, code}`: `written`; `replayed` (the flow already has that step, nothing written); `not_yours` (another user owns the flow); `unknown_flow` (a later step of a flow nobody started). `_shared/places/add-funnel.ts` calls it. A refused or failed step never fails the add: the step lands on a fresh flow of the caller's own (`add_started` first), or is logged and dropped.

## The steps

| Step | Written by | When |
|---|---|---|
| `add_started` | whichever door mints the flow | first step of every flow |
| `tier_shown` | `consumer-place-create-get` (pricing read) | the read answered a paid add's price, and the body named its flow (`flow_id`) or asked for one (`start_flow: true`) |
| `checkout_started` | `consumer-place-create-start` | a Stripe Checkout opened; the payment row keeps the flow in `place_creation_payments.funnel_flow_id` |
| `add_paid` | the payment row's move to `paid` | Checkout's return, the cron or the platform webhook; one step whichever runner moves it |
| `place_added` | `consumer-place-create` and `business-place-create` when they **created** the place; the payment row's move to `created` | a place was added |
| `add_abandoned` | the payment row's move to `expired` | the Checkout ended unpaid |

The free doors take an optional `flow_id` in the body (`consumer-place-create`, `consumer-place-create-start`); today's phone build sends none, so each free add is a flow of its own (`add_started` + `place_added`), and Business › Add and claim always is. Opening a place Mesita already holds writes nothing. The moves of a payment row write their step from `PlaceCreateDb.move` (`FUNNEL_STEP_ON`), so every runner is covered and the unique key keeps it to one. Each such step takes the door of the flow's `add_started` row (`flowDoor`): a payment opened at Business › Add and claim's tier step (MESITA-6478) stays `business`. Business › Add and claim with the tier step mints its flow on the pricing read (`add_started` + `tier_shown`, door business) and carries it to the start.

## The weekly count

`admin-pricing-get` answers `add_funnel`: the last eight weeks (Monday 00:00 UTC, this week first), each with its count of every step and `place_added` by door, read from the raw rows on every load (paged by id past PostgREST's 1,000-row answer; `capped` past 50,000 rows). Admin › Pricing shows it as **Places added per week**: Added, Guests, Business, Checkouts, Paid, Abandoned. A failed count answers `add_funnel: null` and the prices still load. Under it, **Add and upgrade funnels** (`admin-pricing-funnel`, MESITA-6474) counts the same rows by flow: of the flows started in the last 30 days, how many reached each step ([Upgrade through the claim › In Admin](../discovery/premier-upgrade-via-claim.md#in-admin)).
