// Supabase Edge Function — consumer-premier-upgrade-start
//
// MESITA-6467 (pricing plan step 4): an Upgrade press on a place goes
// through its claim. The server says what comes next and mints the upgrade
// flow (funnel_events, funnel `upgrade`, step upgrade_started) that the claim
// EFs and the Premier doors carry (_shared/premier/upgrade-start.ts).
//
// Body: { place_id: uuid }
// Response: { ok: true, next: "tier" | "claim", flow_id: uuid | null }
//   tier   the caller owns the place (or, while premier_subscriptions is off,
//          nobody does and the one-time sponsor sale still runs): pick Pro or
//          Max and pay with consumer-premier-refill-start, flow_id in its body
//   claim  nobody owns it: claim it on the Business side with the flow
//          (business-place-code-call / business-verification-request), then
//          the tier once the claim is verified
//   flow_id null: the step could not be written; the upgrade goes on untracked
//         | { ok: false, code: "not_found" | "archived" | "unlisted", error }  (HTTP 200)
//         | 400 { ok: false, code: "place_invalid", error }
//         | 403 { ok: false, code: "place_managed_by_owner", error }  (someone else owns it; no flow)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { flagOn } from "../_shared/core/flags.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { checkRefill } from "../_shared/premier/premier-purchase.ts";
import { refillSeats } from "../_shared/premier/refill-checkout.ts";
import { upgradeFunnel } from "../_shared/premier/upgrade-funnel.ts";
import { startUpgrade } from "../_shared/premier/upgrade-start.ts";

serveJson("consumer-premier-upgrade-start", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, code: "place_invalid", error: "place_id must be a Mesita place id" }, 400);

  return await startUpgrade({
    place: (id) => checkRefill(admin, id, 1, { upgradeOk: true }),
    seats: (id) => refillSeats(admin, id),
    claimGated: () => flagOn(admin, "premier_subscriptions"),
    funnel: upgradeFunnel(admin),
    now: () => Date.now(),
  }, user.id, placeId);
});
