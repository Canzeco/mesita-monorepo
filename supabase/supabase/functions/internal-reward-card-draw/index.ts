// Supabase Edge Function — internal-reward-card-draw (internal caller)
//
// MESITA-7704: draws one Rewards card picture and keeps it in the public
// bucket `reward-cards`. The card's door claims the picture first
// (reward_card_picture_claim) and calls this in the background, so a draw that
// fails or runs out of memory never touches a guest's card.
//
// Body: { place_id: uuid, photo_url: string | null, layout: "apple" | "google",
//         filled: 0..total, total: 5 | 8 | 10 }
// Response: { ok: true, path, ms }
//   400 bad ask
//   500 with request_id: nothing stored, the reason kept on the picture's row
//
// Auth: verify_jwt = true + requireInternalRequest (service-role bearer).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { drawCardPicture, drawDeps, readAsk } from "../_shared/rewards/card-picture-draw.ts";

serveJson("internal-reward-card-draw", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const ask = readAsk(bodyRes.body);
  if (!ask) return json({ ok: false, error: "Not a card picture" }, 400);

  const started = performance.now();
  try {
    const path = await drawCardPicture(drawDeps(env.url, admin), ask);
    const ms = Math.round(performance.now() - started);
    console.log("[internal-reward-card-draw]", JSON.stringify({ path, ms }));
    return json({ ok: true, path, ms });
  } catch (err) {
    return failWithRequestId("internal-reward-card-draw", "Couldn't draw the card", err);
  }
});
