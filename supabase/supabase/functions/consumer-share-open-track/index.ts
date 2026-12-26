// Supabase Edge Function — consumer-share-open-track
//
// MESITA-5060: someone opened a link that carried a share code. Public: the
// friend who opens it usually has no account yet. One row per code × place ×
// browser (`visitor`, a random id the browser made); a repeat does nothing.
// An unknown code or place is not an error to the visitor: it answers ok and
// records nothing.
//
// Body: { code: string, visitor: string, place?: uuid | slug }
// Response: { ok: true }; 400 a bad code, visitor or place (checked before the
// limit); 429 code `limit` past share_opens_per_caller_hour; 500 with a
// request_id when the insert fails. A place that resolves to nothing answers
// ok before the limit is counted.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { callerLimitRefusal, callerLimitSubject } from "../_shared/core/limits.ts";
import { isPlaceRef, isShareCode, isVisitorId } from "../_shared/social/share-codes.ts";
import { resolvePlaceRef } from "../_shared/social/share-place-ref.ts";

serveJson("consumer-share-open-track", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, env } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { code, visitor, place } = bodyRes.body;
  if (!isShareCode(code)) return json({ ok: false, error: "code must be a share code" }, 400);
  if (!isVisitorId(visitor)) return json({ ok: false, error: "visitor must be a browser id" }, 400);
  if (place != null && !isPlaceRef(place)) return json({ ok: false, error: "place must be a place id or slug" }, 400);

  const placeId = await resolvePlaceRef(admin, (place as string | undefined) ?? null);
  if (place != null && !placeId) return json({ ok: true }); // a place that is gone

  // MESITA-6162: the door is public and `visitor` is any id the caller makes
  // up, so the row count is bounded per caller (the address), not per visitor.
  const refused = await callerLimitRefusal(
    admin,
    "consumer-share-open-track",
    "share_opens_per_caller_hour",
    await callerLimitSubject(req, env),
    { code: "limit", error: "Too many link opens right now." },
  );
  if (refused) return refused;

  const { error } = await admin.from("share_opens").insert({ code, visitor, place_id: placeId });
  // 23505: this browser already opened this code's link to this place.
  // 23503: no such code.
  if (error && error.code !== "23505" && error.code !== "23503") {
    return failWithRequestId("consumer-share-open-track", "Couldn't record that.", error, { step: "share_opens" });
  }
  return json({ ok: true });
});
