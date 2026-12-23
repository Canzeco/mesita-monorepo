// Supabase Edge Function — service-reward-scan
//
// MESITA-7703: Mesita Service opened a guest's Rewards card QR. The scan
// itself counts (Pato): this counts today's visit, with no tap. One visit a
// day a guest a place, on the place's calendar, and a full card counts no
// more until it is redeemed: the database decides (reward_visit).
//
// No sign-in: anyone who scans the card is the place's staff, as with the
// Pay QR. The card's own guest, signed in, is refused.
//
// Where Rewards is off, a full card still answers full and any other paused,
// and nothing is counted.
//
// Body: { code, scanner_id?: uuid the scanning browser keeps }
// Response: { ok: true, outcome: counted | filled | already_today | full | paused,
//             place: { id, name }, guest: { first_name }, visits,
//             visits_to_fill, cycle, full, reward_line }
//   400 bad_request · 403 own_card · 404 card_gone · 409 card_left | card_off
//   429 card_scan_limit { retry_at } · 503 not_ready | try_again

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { scanCard, scanDeps } from "../_shared/rewards/scan.ts";

serveJson("service-reward-scan", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  try {
    // The order of checks, the switch among them, is scan.ts.
    return await scanCard(scanDeps("service-reward-scan", "reward_scans_per_card_hour", { req, env: ctx.env, admin: ctx.admin }), bodyRes.body);
  } catch (err) {
    return failWithRequestId("service-reward-scan", "Couldn't read that card. Try again.", err);
  }
});
