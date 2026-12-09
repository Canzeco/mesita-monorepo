// business-place-create's tier step (MESITA-6478): Business › Add and
// claim's Standard / Pro / Max before payment, behind premier_subscriptions,
// through the consumer door's paid-add code with door "business". The
// actions and their answers are documented in business-place-create/index.ts
// and docs/discovery/premier-at-add.md#the-business-door.

import { json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { runInBackground } from "../core/background.ts";
import { flagOn } from "../core/flags.ts";
import { ensureConsumer } from "./business-request.ts";
import { isUuid, parseGooglePlaceId } from "../places/place-id.ts";
import { boostLivemode, boostStripeKey, isAllowedReturnUrl, stripeClient } from "../integrations/stripe/stripe.ts";
import { placeCreatePricing, startPlaceCreateCheckout } from "../places/place-create-checkout.ts";
import { advanceForPoll, logEvent, parsePlan, supabasePlaceCreateDb, supabasePlaceDeps, viewOf } from "../places/place-create-payment.ts";

const NOT_FOUND = { ok: false, code: "not_found", error: "We couldn't find that payment." };

/** The paid add at the Business door (MESITA-6478). */
export async function businessAddTierStep(ctx: UserRequest, headers: Headers, body: Record<string, unknown>): Promise<Response> {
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
