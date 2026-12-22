// Supabase Edge Function — consumer-premier-upgrade-start
//
// MESITA-6467 (pricing plan step 4): an Upgrade press on a place. The server
// mints the upgrade flow (funnel_events, funnel `upgrade`, step
// upgrade_started) that the Premier doors carry (_shared/premier/upgrade-start.ts).
// Its claim gate left with the subscription path (MESITA-7313): the answer is
// always "tier"; installed apps that still handle "claim" never get it.
//
// Body: { place_id: uuid }
// Response: { ok: true, next: "tier", flow_id: uuid | null }
//   tier   pick Premier and pay with consumer-premier-refill-start, flow_id
//          in its body; anyone, any place (MESITA-6931)
//   flow_id null: the step could not be written; the upgrade goes on untracked
//         | { ok: false, code: "not_found" | "archived" | "unlisted", error }  (HTTP 200)
//         | 400 { ok: false, code: "place_invalid", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityRefusal } from "../_shared/core/capabilities.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { checkRefill } from "../_shared/premier/premier-purchase.ts";
import { upgradeFunnel } from "../_shared/premier/upgrade-funnel.ts";
import { startUpgrade } from "../_shared/premier/upgrade-start.ts";

serveJson("consumer-premier-upgrade-start", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  // MESITA-7700: off, this door refuses before anything is read or charged.
  const off = await capabilityRefusal(ctx.admin, "premier");
  if (off) return off;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, code: "place_invalid", error: "place_id must be a Mesita place id" }, 400);

  return await startUpgrade({
    place: (id) => checkRefill(admin, id, 1, { upgradeOk: true }),
    funnel: upgradeFunnel(admin),
  }, user.id, placeId);
});
