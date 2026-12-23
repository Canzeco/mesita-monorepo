// Supabase Edge Function — business-rewards-save
//
// MESITA-7703: the owner's three settings and the card's switch. The number
// applies to cards as they start their next cycle: a card in progress keeps
// the number it started with (reward_redeem, MESITA-7702).
//
// Body: { place_id: uuid, visits_to_fill: 5 | 8 | 10, enabled: boolean,
//         reward_line?: string | null (60 characters, empty by default),
//         nearby_notice?: boolean (default true),
//         updated_at?: the one the page read, unchanged; null when it read a
//                      card never saved; absent, the last save wins }
// Response: { ok: true, settings: { saved, enabled, visits_to_fill, reward_line, nearby_notice, updated_at } }
//   400 bad_number | bad_switch | bad_line | line_too_long | bad_stamp
//   403 viewer_only · 404 not_available | not_found
//   409 stale (someone saved since; nothing was written) · 503 try_again

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canEdit, requirePlaceAccess, viewerRefused } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { openGate } from "../_shared/rewards/gate.ts";
import { callRewardRpc, readRewardSettings, readSettingsInput, settingsFrom } from "../_shared/rewards/rewards.ts";

const stale = () => json({ ok: false, code: "stale", error: "Someone changed this card since you opened it. Check it and save again." }, 409);

serveJson("business-rewards-save", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const gate = await openGate(admin, placeId);
  if (gate instanceof Response) return gate;
  const read = readSettingsInput(bodyRes.body);
  if (!read.ok) return json({ ok: false, code: read.code, error: read.error }, 400);
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canEdit(access.role)) return viewerRefused();

  try {
    // The page read a card never saved: a first save must not replace the one
    // a teammate made meanwhile (MESITA-7708).
    if (bodyRes.body.updated_at === null && (await readRewardSettings(admin, placeId)).saved) return stale();
    const r = await callRewardRpc(admin, "reward_settings_save", {
      p_place_id: placeId,
      p_visits_to_fill: read.input.visits_to_fill,
      p_enabled: read.input.enabled,
      p_reward_line: read.input.reward_line,
      p_nearby_notice: read.input.nearby_notice,
      p_by: user.id,
      p_expect_updated_at: read.input.expect_updated_at,
    });
    if (r.outcome === "no_place") return json({ ok: false, code: "not_found", error: "Place not found" }, 404);
    if (r.outcome === "stale") return stale();
    if (r.outcome !== "saved") return json({ ok: false, code: String(r.outcome), error: "Couldn't save that" }, 400);
    console.log("[business-rewards-save]", JSON.stringify({ place_id: placeId, enabled: r.enabled, visits_to_fill: r.visits_to_fill }));
    return json({ ok: true, settings: settingsFrom(r) });
  } catch (err) {
    return failWithRequestId("business-rewards-save", "Couldn't save Rewards. Try again.", err);
  }
});
