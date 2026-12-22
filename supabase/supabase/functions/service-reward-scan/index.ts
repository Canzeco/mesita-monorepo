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
// Body: { code }
// Response: { ok: true, outcome: counted | filled | already_today | full,
//             place: { id, name }, guest: { first_name }, visits,
//             visits_to_fill, cycle, full, reward_line }
//   400 bad_request · 403 own_card · 404 not_available | card_gone
//   409 card_left | card_off

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityRefusal } from "../_shared/core/capabilities.ts";
import { openRequest } from "../_shared/core/request.ts";
import { cardCodeSecret } from "../_shared/rewards/card-code.ts";
import { cardOfCode, ownCardRefusal, scanCard, scanDeps } from "../_shared/rewards/scan.ts";

serveJson("service-reward-scan", async (req) => {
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
    return await scanCard(deps, code);
  } catch (err) {
    return failWithRequestId("service-reward-scan", "Couldn't read that card. Try again.", err);
  }
});
