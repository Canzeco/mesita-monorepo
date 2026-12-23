// Supabase Edge Function — business-rewards-sheet-get
//
// MESITA-7739: the sheet a place prints for its Rewards card, drawn on each
// call and stored nowhere: one Letter page with the place's name and the QR
// guests scan. It never says the number of visits or the reward, so the paper
// stays right when they change. Anyone on the place's team gets it.
//
// Body: { place_id: uuid, language: "en" | "es" }
// Response: { ok: true, file_name, pdf: base64, svg, card_url }
//   404 not_available (Rewards is off at this place) | not_found · 503 try_again

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { placeCardUrl } from "../_shared/rewards/card-code.ts";
import { openGate } from "../_shared/rewards/gate.ts";
import { poweredBy, readRewardPlace } from "../_shared/rewards/rewards.ts";
import { qrSvg, sheetPdf } from "../_shared/rewards/sheet.ts";

serveJson("business-rewards-sheet-get", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, language } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (language !== "en" && language !== "es") return json({ ok: false, error: "language must be en or es" }, 400);
  const gate = await openGate(admin, placeId);
  if (gate instanceof Response) return gate;
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  try {
    const place = await readRewardPlace(admin, placeId);
    if (!place) return json({ ok: false, code: "not_found", error: "Place not found" }, 404);
    const url = placeCardUrl(place.id);
    const pdf = await sheetPdf({ name: place.name, url, language, poweredBy: poweredBy(place, gate.premierOn) });
    return json({ ok: true, file_name: `mesita-rewards-${place.slug ?? place.id}.pdf`, pdf: encodeBase64(pdf), svg: qrSvg(url), card_url: url });
  } catch (err) {
    return failWithRequestId("business-rewards-sheet-get", "Couldn't make the sheet. Try again.", err);
  }
});
