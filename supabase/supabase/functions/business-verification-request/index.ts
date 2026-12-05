// Supabase Edge Function — business-verification-request
//
// MESITA-3103. "This is my place." The caller's name, role and note become a
// pending request a super-admin approves or rejects in the Business app's
// Internal page. Three requests per guest per day. Never says whether anyone
// else runs the place. (Phone match left with phone sign-in, MESITA-3105: a
// Google account carries no phone to compare.) The request carries a WhatsApp
// number Mesita writes to while it checks (MESITA-3127); the other way in is
// the claim call (business-place-code-call).
//
// Body: { place_id: uuid, name?: string, role?: string, contact?: string, note?: string }
//   contact is stored in E.164 (MESITA-5909): a local number takes the place's
//   country (MXN → +52, USD → +1); one that cannot be read is invalid_contact.
// Response: { ok: true, outcome: "pending" | "already_pending" | "already_owner" | "needs_details" }
//         | { ok: false, code: "no_account" | "too_many_requests" | "invalid" | "invalid_contact", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { ensureConsumer } from "../_shared/business/business-request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { requestVerification } from "../_shared/business/place-verification.ts";

serveJson("business-verification-request", async (req) => {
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
    return json({ ok: false, code: "no_account", error: "Sign in with your phone number to claim a place" }, 400);
  }

  return await requestVerification(admin, user.id, placeId, bodyRes.body);
});
