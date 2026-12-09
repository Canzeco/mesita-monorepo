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
// THE TIER STEP (MESITA-6478, pricing plan step 3 at the Business door;
// behind the `premier_subscriptions` flag). The same paid add as the phone's
// consumer door (consumer-place-create-get / -start, MESITA-6466), through
// the same shared code (_shared/places/place-create-checkout.ts and
// place-create-payment.ts) with door "business":
//   { action: "pricing"[, flow_id] } → { ok, tiers: false } while the flag
//       is off (the client adds for free, as above). On: placeCreatePricing's
//       answer (price_cents, options: Standard first, Pro and Max with
//       renews_on and renewal_cents, mode, partner_codes: false, no_refund,
//       flow_id) and `tiers: paid`, where `paid` is Configurations ›
//       Creation's charging switch (off: the free create still serves).
//   { action: "start", google_place_id, plan: 0 | 1 | 2, return_url[, name,
//       flow_id] } → startPlaceCreateCheckout's answers (url + row_id;
//       exists; free_mode; refusals). Flag off: 409 `tiers_off`, nothing
//       opens. Standard is one payment; Pro or Max is ONE Checkout in mode
//       subscription ($10 + the first year, no trial). No partner code is
//       ever sent from here. Choosing Pro or Max grants no control: the
//       place is created with no owner and the claim follows as always.
//   { action: "status", row_id[, cancel] } → the caller's own payment row,
//       moved along (consumer-place-create-get's row read): { status,
//       place, plan, ... }. Another user's row, or none, is 404 not_found.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest, type UserRequest } from "../_shared/core/request.ts";
import { handleCreatePlace, openLog } from "../_shared/places/create-place-handler.ts";
import { businessCreateGate, businessCreateReply } from "../_shared/business/create-place-gate.ts";
import { ensureConsumer } from "../_shared/business/business-request.ts";
import { isUuid, parseGooglePlaceId } from "../_shared/places/place-id.ts";
import { runInBackground } from "../_shared/core/background.ts";
import { placeAdded } from "../_shared/places/add-funnel.ts";
import { flagOn } from "../_shared/core/flags.ts";
import { boostLivemode, boostStripeKey, isAllowedReturnUrl, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { placeCreatePricing, startPlaceCreateCheckout } from "../_shared/places/place-create-checkout.ts";
import {
  advanceForPoll,
  logEvent,
  parsePlan,
  supabasePlaceCreateDb,
  supabasePlaceDeps,
  viewOf,
} from "../_shared/places/place-create-payment.ts";

const CALLER = "business-place-create";
const NOT_FOUND = { ok: false, code: "not_found", error: "We couldn't find that payment." };

serveJson("business-place-create", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const body = await readJsonOr<Record<string, unknown>>(req, {});
  if (body.action === "pricing" || body.action === "start" || body.action === "status") {
    return await tierStep(ctx, req.headers, body);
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

/** The paid add at the Business door (MESITA-6478). */
async function tierStep(ctx: UserRequest, headers: Headers, body: Record<string, unknown>): Promise<Response> {
  const { admin, user } = ctx;
  const on = await flagOn(admin, "premier_subscriptions");

  if (body.action === "pricing") {
    if (!on) return json({ ok: true, tiers: false });
    const pricing = await placeCreatePricing(admin, { userId: user.id, sentFlowId: body.flow_id, startFlow: true, door: "business" });
    return json({ ...pricing, tiers: pricing.paid === true && Array.isArray(pricing.options) });
  }

  if (!on) return json({ ok: false, code: "tiers_off", error: "Adding a place has no tiers right now." }, 409);
  // A payment row is a guest's: the owner's consumers row first.
  const consumer = await ensureConsumer(admin, user);
  if (!consumer.ok) return json({ ok: false, code: consumer.code, error: consumer.error }, consumer.status);

  if (body.action === "status") {
    if (!isUuid(body.row_id)) return json(NOT_FOUND, 404);
    const db = supabasePlaceCreateDb(admin);
    const places = supabasePlaceDeps(admin);
    let row = await db.get(body.row_id);
    if (!row || row.consumer_id !== user.id) return json(NOT_FOUND, 404);
    const key = boostStripeKey();
    if (key) {
      try {
        row = await advanceForPoll(db, stripeClient(key), places, row, {
          livemode: boostLivemode(),
          nowMs: Date.now(),
          cancel: body.cancel === true,
          background: runInBackground,
        });
      } catch (err) {
        logEvent("poll_failed", { row_id: row.id, door: "business", error: String(err) }, "error");
      }
    }
    return json(await viewOf(places, row));
  }

  // start
  const googlePlaceId = parseGooglePlaceId(body.google_place_id);
  const returnUrl = typeof body.return_url === "string" ? body.return_url : "";
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 300) : null;
  if (!googlePlaceId) return json({ ok: false, code: "invalid", error: "google_place_id is required" }, 400);
  if (!isAllowedReturnUrl(returnUrl)) return json({ ok: false, code: "invalid", error: "return_url is not a Mesita address" }, 400);
  const plan = parsePlan(body.plan);
  if (plan === null) return json({ ok: false, code: "invalid", error: "plan must be 0, 1 or 2" }, 400);
  return await startPlaceCreateCheckout({ ...ctx, headers }, { googlePlaceId, name, returnUrl, plan, flowId: body.flow_id, door: "business" });
}
