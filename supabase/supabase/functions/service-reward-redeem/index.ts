// Supabase Edge Function — service-reward-redeem
//
// MESITA-7703: Given. The staff handed the guest what a full card earns; the
// card starts its next cycle at zero with the place's number as it is now
// (reward_redeem). Works under every switch: what was earned is owed.
//
// Body: { code, cycle?: the one the staff saw, scanner_id?: uuid }
// Response: { ok: true, outcome: redeemed | already_given, given_at, place: { id, name },
//             guest: { first_name }, visits, visits_to_fill, cycle, full, reward_line }
//   400 bad_request · 403 own_card · 404 card_gone · 409 not_full
//   429 card_scan_limit { retry_at } · 503 not_ready

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { redeemCard, scanDeps } from "../_shared/rewards/scan.ts";

serveJson("service-reward-redeem", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  try {
    // The order of checks, the switch among them, is scan.ts.
    return await redeemCard(scanDeps("service-reward-redeem", "reward_gives_per_card_hour", { req, env: ctx.env, admin: ctx.admin }), bodyRes.body);
  } catch (err) {
    return failWithRequestId("service-reward-redeem", "Couldn't read that card. Try again.", err);
  }
});
