// Supabase Edge Function — business-web-call-place-code
//
// MESITA-3127. "Call the place": a Twilio call to the place's listing phone
// says a new 6-digit code (it replaces any earlier one). The caller types it
// into business-web-check-place-code. 3 calls per place and 5 per guest a
// rolling day (place_take_verification_send). Refuses `claimed` while
// someone else holds the owner seat (MESITA-3155).
// Calls are OFF while we test (MESITA-3594; CALLS_LIVE in _shared/business/place-call-code.ts). With it false, no call goes out:
// the code would be TEST_CODE and the reply would say `test: true`.
//
// Body: { place_id: uuid }
// Response: { ok: true, outcome: "calling", masked_phone, minutes, test } | { ok: true, outcome: "already_owner" }
//         | { ok: false, code: "no_account" | "no_phone" | "claimed" | "too_many_calls" | "call_failed" | "invalid" | "not_found", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { ensureConsumer } from "../_shared/business/business-request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { callPlaceCode } from "../_shared/business/place-code-call-start.ts";

serveJson("business-web-call-place-code", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, code: "invalid", error: "place_id must be a Mesita place id" }, 400);

  const consumer = await ensureConsumer(admin, user);
  if (!consumer.ok) return json({ ok: false, error: consumer.error, code: consumer.code ?? null }, consumer.status);
  if (!consumer.consumerId) {
    return json({ ok: false, code: "no_account", error: "Sign in again to claim a place" }, 400);
  }

  return await callPlaceCode(admin, user, placeId);
});
