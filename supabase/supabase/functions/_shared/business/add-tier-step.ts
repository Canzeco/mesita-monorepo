// business-place-create's tier step (MESITA-6478): Business › Add and
// claim's "Add place" (US$20) / "Add place with Premier" before payment,
// through the consumer door's paid-add code with door "business". It does
// not wait on Premier subscriptions (MESITA-6697, Pato, 2026-12-11): adding
// is paid wherever Settings › Places › Creation charges. The
// actions and their answers are documented in business-place-create/index.ts
// and docs/premier/at-add.md#the-business-door.

import { json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { ensureConsumer } from "../consumers/ensure-consumer.ts";
import { isUuid, parseGooglePlaceId } from "../places/place-id.ts";
import { isAllowedReturnUrl } from "../integrations/stripe/stripe.ts";
import { placeCreatePricing, startPlaceCreateCheckout } from "../places/place-create-checkout.ts";
import { NOT_FOUND, pollPlaceCreateRow } from "../places/place-create-poll.ts";
import { supabasePlaceCreateDb, supabasePlaceDeps } from "../places/place-create-store.ts";
import { parsePlan } from "../places/place-create-row.ts";

/** The paid add at the Business door (MESITA-6478). */
export async function businessAddTierStep(ctx: UserRequest, headers: Headers, body: Record<string, unknown>): Promise<Response> {
  const { admin, user } = ctx;

  if (body.action === "pricing") {
    const pricing = await placeCreatePricing(admin, { userId: user.id, sentFlowId: body.flow_id, startFlow: true, door: "business" });
    return json({ ...pricing, tiers: pricing.paid === true && Array.isArray(pricing.options) });
  }

  // A payment row is a guest's: the owner's consumers row first.
  const consumer = await ensureConsumer(admin, user);
  if (!consumer.ok) return json({ ok: false, code: consumer.code, error: consumer.error }, consumer.status);

  if (body.action === "status") {
    if (!isUuid(body.row_id)) return json(NOT_FOUND, 404);
    const db = supabasePlaceCreateDb(admin);
    const places = supabasePlaceDeps(admin);
    const row = await db.get(body.row_id);
    if (!row || row.consumer_id !== user.id) return json(NOT_FOUND, 404);
    return await pollPlaceCreateRow(db, places, row, { cancel: body.cancel === true, door: "business" });
  }

  // start
  const googlePlaceId = parseGooglePlaceId(body.google_place_id);
  const returnUrl = typeof body.return_url === "string" ? body.return_url : "";
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 300) : null;
  if (!googlePlaceId) return json({ ok: false, code: "invalid", error: "google_place_id is required" }, 400);
  if (!isAllowedReturnUrl(returnUrl)) return json({ ok: false, code: "invalid", error: "return_url is not a Mesita address" }, 400);
  const plan = parsePlan(body.plan);
  if (plan === null) return json({ ok: false, code: "invalid", error: "plan must be 0" }, 400);
  return await startPlaceCreateCheckout({ ...ctx, headers }, { googlePlaceId, name, returnUrl, plan, partnerCode: body.partner_code, flowId: body.flow_id, door: "business" });
}
