// Supabase Edge Function — business-place-code-call
//
// MESITA-3127. "Call the place": a Twilio call to the place's listing phone
// says a new 6-digit code (it replaces any earlier one). The caller types it
// into business-place-code-check. 3 calls per place and 5 per guest a
// rolling day (place_take_verification_send). Refuses `claimed` while
// someone else holds the owner seat (MESITA-3155), unless `join` is true: the
// caller asks that owner to let them in (MESITA-7447), and the right code
// makes a request, never a seat.
// Real calls are the claim_calls_live feature flag (MESITA-5688). Off, no
// call goes out: the code is TEST_CODE and the reply says `test: true`.
//
// Body: { place_id: uuid, flow_id?: uuid, join?: true }
//   flow_id (MESITA-6467): the upgrade flow consumer-premier-upgrade-start
//   minted for this user on this place; a call that rings writes
//   claim_started on it (_shared/premier/upgrade-funnel.ts). Another user's
//   flow, or one for another place, writes nothing; the call goes on.
// Response: { ok: true, outcome: "calling", masked_phone, minutes, test } | { ok: true, outcome: "already_owner" | "asked" }
//         | { ok: false, code: "no_account" | "no_phone" | "claimed" | "join_declined" | "too_many_calls" | "call_failed" | "invalid" | "not_found", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { ensureConsumer } from "../_shared/business/business-request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { callPlaceCode } from "../_shared/business/place-code-call-start.ts";
import { afterClaimStart, upgradeFunnel } from "../_shared/premier/upgrade-funnel.ts";

serveJson("business-place-code-call", async (req) => {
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

  const res = await callPlaceCode(admin, user, placeId, bodyRes.body.join === true);
  return await afterClaimStart(upgradeFunnel(admin), res, { sentFlowId: bodyRes.body.flow_id, userId: user.id, placeId, started: ["calling"] });
});
