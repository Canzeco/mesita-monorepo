// Supabase Edge Function — business-place-create
//
// MESITA-3112. Business › Claim your place › "Add and claim": an owner whose
// place Mesita doesn't hold yet adds it from its Google listing, exactly as
// the consumer app's Add a place does (consumer-place-create):
//   1. a Google account (requireBusinessRequest),
//   2. GET: a google_place_id Mesita holds answers 200 `created: false`,
//      before any Google spend,
//   3. the caller's consumers row (ensureConsumer), BEFORE any Google spend
//      (no daily add limit: an owner may add any number a day, MESITA-6308),
//   4. createMinimalPlace (dedupe → Google spine → ready), 201
//      `created: true`; a lost unique-index race answers like step 2.
// Every outcome leaves one place_open_events row. A place this call CREATED
// writes add_started + place_added on a fresh add flow, door business
// (MESITA-6390), past the answer.
//
// The consumer app's "Create the profile on open" switch does not gate this
// door: putting its own place on Mesita is what the Business app is for.
// (Pato's live instruction, 2026-11-02, reverses
// MESITA-1632's "a business account must never create a place".)
//
// CREATED ≠ OWNED: this writes no place_members row. The owner goes on to
// the claim form and Mesita reviews the request as for any place.
//
// ENRICH ON ADD (MESITA-3140, as a guest's first view after Generate,
// MESITA-2952): a fresh create counts the adder as the place's first request
// (`applyPlaceRequest`), so with "Enrich after N views" at 1 the same Render
// run starts and the place wears Enriching. A failed count never fails the add.
//
// Body: { googlePlaceId: string }
// Response: { ok: true, created: boolean, enriching?: boolean, place: { id, ... } }
//
// THE TIER STEP (MESITA-6478; since MESITA-6697 no longer behind a flag).
// The same paid add as the phone's consumer door (consumer-place-create-get /
// -start), through the same shared code (_shared/places/place-create-checkout.ts
// and place-create-payment.ts) with door "business":
//   { action: "pricing"[, flow_id] } → placeCreatePricing's answer
//       (price_cents, options: "Add place" US$10 and "Add place with Premier",
//       no_refund, flow_id) and `tiers: paid`, where `paid` is
//       Configurations › Creation's charging switch (off: the free create
//       still serves).
//   { action: "start", google_place_id, plan: 0 | 1, return_url[, name,
//       flow_id, partner_code] } → startPlaceCreateCheckout's answers (url + row_id;
//       exists; free_mode; refusals). One payment: the place, or the place
//       plus a year of Premier. A partner_code takes 20% off either (MESITA-6759).
//       Choosing Premier grants no control: the place is created with no
//       owner and the claim follows as always.
//   { action: "status", row_id[, cancel] } → the caller's own payment row,
//       moved along (consumer-place-create-get's row read): { status,
//       place, plan, ... }. Another user's row, or none, is 404 not_found.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { handleCreatePlace, openLog } from "../_shared/places/create-place-handler.ts";
import { businessCreateGate, businessCreateReply } from "../_shared/business/create-place-gate.ts";
import { parseGooglePlaceId } from "../_shared/places/place-id.ts";
import { businessAddTierStep } from "../_shared/business/add-tier-step.ts";
import { runInBackground } from "../_shared/core/background.ts";
import { placeAdded } from "../_shared/places/add-funnel.ts";

const CALLER = "business-place-create";

serveJson("business-place-create", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const body = await readJsonOr<Record<string, unknown>>(req, {});
  if (body.action === "pricing" || body.action === "start" || body.action === "status") {
    return await businessAddTierStep(ctx, req.headers, body);
  }

  const googlePlaceId = parseGooglePlaceId(body.googlePlaceId);
  if (!googlePlaceId) {
    return json({ ok: false, error: "googlePlaceId is required" }, 400);
  }

  const log = openLog(admin, googlePlaceId, user.id, CALLER);
  return await handleCreatePlace({ admin }, { googlePlaceId }, {
    callerName: CALLER,
    lookup: "await",
    log,
    gate: () => businessCreateGate(admin, user, log),
    reply: (created, state) => {
      runInBackground(placeAdded(admin, { userId: user.id, door: "business", place: created.place, sentFlowId: null }));
      return businessCreateReply(admin)(created, state);
    },
  });
});
