# The add funnel

Every add of a place leaves raw steps in one table, `funnel_events`: one row per flow per step, written by the Edge Function that ran the step, never by a client. Nothing is counted on write; Admin › Tickets › Sales counts the raw rows when it loads (Rules §2: analytics are computed, never stored). The adds alarm reads the same rows ([Premier at add](../premier/at-add.md)).

## The table

`funnel_events(funnel, flow_id, user_id, place_id, door, step, created_at)`, unique on `(funnel, flow_id, step)`.

- `funnel` is `add` or `upgrade`. The upgrade's five steps and their writers are [Upgrade through the claim](../premier/upgrade-via-claim.md).
- A **flow** is one add by one signed-in user, a random uuid minted by an Edge Function.
- `door` says who added: `consumer` (the phone's Add a place) or `business` (Business › Add and claim). The anonymous guest-web add writes no flow.
- `place_id` has no foreign key, so the history outlives a place.
- EF-only (RLS on, no policy); the reset wipes it; closing an account nulls `user_id` (`NULLED` in `delete-history-free.ts`).

The one writer is the SQL function `funnel_step(funnel, flow_id, user_id, step, place_id, door)`, answering `{ok, code}`: `written`; `replayed` (the flow already has that step); `not_yours` (another user owns the flow); `unknown_flow` (a later step of a flow nobody started). `_shared/places/add-funnel.ts` calls it. A refused or failed step never fails the add: the step lands on a fresh flow of the caller's own (`add_started` first), or is logged and dropped.

## The steps

| Step | Written by | When |
|---|---|---|
| `add_started` | whichever door mints the flow | first step of every flow |
| `tier_shown` | `consumer-place-create-get` (the pricing read) | a paid add's price was answered and the body named its flow or asked for one (`start_flow: true`) |
| `checkout_started` | `consumer-place-create-start` | a Stripe Checkout opened; the payment row keeps the flow in `place_creation_payments.funnel_flow_id` |
| `add_paid` | the payment row's move to `paid` | whichever runner moves it: the return, the cron or the webhook |
| `place_added` | `consumer-place-create` and `business-place-create` when they **created** the place; the payment row's move to `created` | a place was added |
| `add_abandoned` | the payment row's move to `expired` | the Checkout ended unpaid |

The free doors take an optional `flow_id` in the body; the phone sends none, so each free add is a flow of its own (`add_started` + `place_added`), and Business › Add and claim always is. Opening a place Mesita already holds writes nothing. A payment row's moves write their step from `PlaceCreateDb.move` (`FUNNEL_STEP_ON`), so every runner is covered and the unique key keeps it to one. Each such step takes the door of the flow's `add_started` row (`flowDoor`). Business › Add and claim's tier step mints its flow on its pricing read (`add_started` + `tier_shown`, door business) and carries it to the start.

## The counts

`admin-pricing-get` answers `add_funnel`: the last eight weeks (Monday 00:00 UTC, this week first), each with its count of every step and of `place_added` by door, read from the raw rows on every load (paged past PostgREST's 1,000-row answer; `capped` past 50,000 rows). Admin › Tickets › Sales shows it as **Places added per week**: Added, Guests, Business, Checkouts, Paid, Abandoned. A failed count answers `add_funnel: null` and the prices still load. Under it, **Add and upgrade funnels** (`admin-pricing-funnel`) counts the same rows by flow: of the flows started in the last 30 days, how many reached each step ([Upgrade through the claim](../premier/upgrade-via-claim.md#in-admin)).
