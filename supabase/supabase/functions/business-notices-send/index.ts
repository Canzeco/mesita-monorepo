// Supabase Edge Function — business-notices-send
//
// MESITA-8041: a place sends one short notification to the guests who hold
// its Loyalty Card. Behind the flag place_notices. An owner or an editor
// sends; a viewer does not. Mesita checks the words before anything is
// written, and a place sends as often as the limit place_notices_per_place_week
// allows.
//
// Body: { place_id: uuid, id: uuid (the browser's own id for this send, so a
//         second press sends once), body: string (1 to 160 characters) }
// Response: { ok: true, id, recipients, at }
//   400 bad_text | bad_request · 403 viewer_only · 404 not_available | not_found
//   409 no_holders (nobody holds the card) | off (the card is not running)
//   422 text_refused · 429 notice_limit (with retry_at) · 503 text_check_unavailable | try_again

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { runInBackground } from "../_shared/core/background.ts";
import { flagOn } from "../_shared/core/flags.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canEdit, requirePlaceAccess, viewerRefused } from "../_shared/business/place-access.ts";
import { noticeRefusal, noticeText, pushPlaceNotice, sendPlaceNotice } from "../_shared/business/place-notices.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { openGate } from "../_shared/rewards/gate.ts";

serveJson("business-notices-send", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  if (!(await flagOn(admin, "place_notices"))) return json({ ok: false, code: "not_available", error: "Notifications aren't available yet" }, 404);

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, id, body } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const gate = await openGate(admin, placeId);
  if (gate instanceof Response) return gate;
  if (!isUuid(id)) return json({ ok: false, code: "bad_request", error: "id must be a uuid" }, 400);
  const text = noticeText(body);
  if (!text) return json({ ok: false, code: "bad_text", error: "Write up to 160 characters" }, 400);
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canEdit(access.role)) return viewerRefused();

  try {
    const r = await sendPlaceNotice(admin, { id, placeId, userId: user.id, text });
    if (r.outcome === "refused") return noticeRefusal(r.verdict) ?? json({ ok: false, code: "try_again", error: "Couldn't check that. Try again." }, 503);
    if (r.outcome === "limit") return json({ ok: false, code: "notice_limit", error: "You've sent the notifications this place can send for now", retry_at: r.retryAt }, 429);
    if (r.outcome === "off") return json({ ok: false, code: "off", error: "Turn your card on to send a notification" }, 409);
    if (r.outcome === "no_holders") return json({ ok: false, code: "no_holders", error: "Nobody holds your card yet" }, 409);
    if (r.outcome !== "sent") return json({ ok: false, code: r.outcome, error: "Couldn't send that" }, 400);
    // A repeat of one send was pushed by its first answer.
    if (!r.again) runInBackground(pushPlaceNotice(admin, r.id));
    console.log("[business-notices-send]", JSON.stringify({ place_id: placeId, notice_id: r.id, recipients: r.recipients, again: r.again }));
    return json({ ok: true, id: r.id, recipients: r.recipients, at: r.created_at });
  } catch (err) {
    return failWithRequestId("business-notices-send", "Couldn't send the notification. Try again.", err);
  }
});
