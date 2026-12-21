# The doors

Six Edge Functions call Create, one per kind of caller. They share one flow, `handleCreatePlace` (`supabase/supabase/functions/_shared/places/create-place-handler.ts`): look the Google Place ID up, run the caller's gates, call `createMinimalPlace`, then answer. They differ in who may call, which switches gate them, and what they record. The paid add's two extra doors are [the paid add](paid-add.md).

## Admin: `admin-place-create`

A super-admin creates a place from Multiple Places › Create ([Edit](../updation/edit.md)). Body `{ placeId, onOpen? }`. It does no lookup: a held ID is Create's own 409. Create sends no `onOpen` and is never gated; the server still reads the flag (a stored setting, `createOnOpenAdmin`, gates it with 403 `create_on_open_off`), but no page has sent it since the one-place finder left (MESITA-7416). Every outcome writes a `create` row to `admin_operator_events`. Success is 201. The place it makes has no owner.

## Agent: `internal-agent-place-create`

An agent adds places with no operator session (MESITA-6272). The door is internal: `verify_jwt` plus `requireInternalRequest`, called with one `net.http_post` through the Supabase MCP and the pg_cron vault key `scheduler_service_role_key`, `X-Internal-Caller: agent-create` (the snippet is in the EF header). Body `{ googlePlaceIds: [...] }`, 1 to 4 (`_shared/places/agent-place-create.ts`). Each ID runs `handleCreatePlace` as the admin door does, with no lookup and no on-open gate, so a held ID is Create's own 409 and is listed as skipped, never re-created. The places it makes have no owner. The answer is `{ created, skipped }`; every call writes one `create` row to `admin_operator_events` with no actor. Nothing schedules it. To Deep Enrich what it made, wait an hour and call `internal-agent-enrich-start` ([the machine](../enrichment/machine.md)).

## Guest app: `consumer-place-create`

The phone's **Add to Mesita**. It is get-or-create:

1. An anonymous session is refused 401 `sign_in` before anything. A visitor with no account adds only by paying, through the anonymous doors below.
2. A Google Place ID Mesita holds answers 200 `created: false` with the place, before any gate and any Google spend. A held place that is paused or archived answers 409 `place_not_listed`.
3. **Create the profile on open · consumer app** must be on, else 403 `create_on_open_off`.
4. While **Charge to add a place** is on, a new place answers 402 `payment_required` with the price and is never created here; the paid path is the only way in ([the paid add](paid-add.md)).
5. Create runs: no minimum Google reviews, only the allowed categories (MESITA-6901). A create that loses the unique-index race to a concurrent open answers like step 2.

Success is 201 `created: true`. A created place writes `place_added` on the guest's add flow ([the add funnel](add-funnel.md)).

**Where a guest starts Add.** Three doors on the phone lead to one page, `/place/add`: Home's promo card, Search's empty card (`search-card.tsx`) and the results panel's `AddPlaceRow` (`features/discovery/components/results-panel.tsx`). Each pushes the page with the active point or the map centre as `lat`/`lng` (and Search's typed name as `q`) with no sign-in (MESITA-6761). The categories window has no Add row. Before Generate, the Add sheet shows a preview from one verdict (`_shared/places/consumer-create-verdict.ts`) that also guards the create, so the preview never offers Generate when Create would refuse.

## Business: `business-place-create`

Business › Claim your place › **Add and claim** (web-business `/places`; the phone's Business › Add a place), for an owner whose place Mesita lacks. Google sign-in (`requireBusinessRequest`), then:

1. A held place answers 200 `created: false` (paused or archived: 409 `place_not_listed`).
2. The caller's `consumers` row is ensured before any Google spend.
3. Create runs. The create-on-open switches do not gate this door: putting its own place on Mesita is what Business is for.
4. Create starts the build itself; the 201 carries `building: true` while it runs, and the console and the phone show "Building the profile…" and poll the same door until the place answers `state: active`. A held place still building answers 200 `created: false` with `state: building`, so its adder keeps waiting.

It writes no `place_members` row: the owner goes on to the claim. While adding is paid, the same EF also answers the price and takes the payment (`action: pricing | start | status`, [The paid add](paid-add.md)).

## Guest web and the phone app, with no sign-in

mesita.ai's Add a place, and the phone's Add a place for a visitor with no account, pay without an account through `consumer-place-create-anonymous-start` and `consumer-place-create-anonymous-get`. It never creates a place directly: a paid row does ([the paid add](paid-add.md)).

## The paid row

The paid add's create is not an EF of its own: `_shared/places/place-create-moves.ts` runs it from a paid `place_creation_payments` row through `createMinimalPlace` (wired in `place-create-payment.ts`), with that row's id.

## Opens from Google

Every explicit open of a Google-only result through `consumer-place-create` or `business-place-create` writes one `place_open_events` row with its outcome, after the outcome and never blocking it:

- **existing** — Mesita already had the Google Place ID (a lost race included, code `raced`);
- **created**;
- **refused** — the create-on-open switch is off, the place is paused or archived (`place_not_listed`), the payment is required, or a gate refused;
- **failed** — Create answered an error (code `status_<n>`).

The table is EF-only and the reset wipes it. No page counts these rows: the only reader is the Recent activity of Admin's Logs page (`/logs`, off the menu since MESITA-7412) (`_shared/admin/activity-feed.ts`, the newest 50 through `admin-activity-summary-get`). Places are never pre-created: opening a Google-only result's full profile is the one thing that mints a place implicitly, and the two create-on-open switches gate only that.
