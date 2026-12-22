// Supabase Edge Function — service-reward-redeem
//
// MESITA-7703: Given. The staff handed the guest what a full card earns; the
// card starts its next cycle at zero with the place's number as it is now
// (reward_redeem). Works while the place's card is off: what was earned is owed.
//
// Body: { code }
// Response: { ok: true, outcome: redeemed, place: { id, name },
//             guest: { first_name }, visits, visits_to_fill, cycle, full, reward_line }
//   400 bad_request · 403 own_card · 404 not_available | card_gone · 409 not_full

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityRefusal } from "../_shared/core/capabilities.ts";
import { openRequest } from "../_shared/core/request.ts";
import { cardCodeSecret } from "../_shared/rewards/card-code.ts";
import { cardOfCode, ownCardRefusal, redeemCard, scanDeps } from "../_shared/rewards/scan.ts";

serveJson("service-reward-redeem", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;
  const off = await capabilityRefusal(admin, "rewards");
  if (off) return off;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const code = bodyRes.body.code;
  if (typeof code !== "string") return json({ ok: false, code: "bad_request", error: "Scan the guest's card again" }, 400);

  try {
    const deps = scanDeps(admin, cardCodeSecret(env.serviceKey));
    const card = await cardOfCode(deps, code);
    const own = card ? await ownCardRefusal(req, env, card.consumer_id) : null;
    if (own) return own;
    return await redeemCard(deps, code);
  } catch (err) {
    return failWithRequestId("service-reward-redeem", "Couldn't read that card. Try again.", err);
  }
});
