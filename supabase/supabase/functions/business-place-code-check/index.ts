// Supabase Edge Function — business-place-code-check
//
// MESITA-3127. The 6-digit code the claim call said (the check itself is
// _shared/business/place-code-check.ts). Right → the code is
// spent and place_verification_approve writes the guest in (method
// 'phone_code', owner while the seat is free, else editor). Wrong → one of
// five tries is used (counted in the DB, so parallel guesses each pay). A
// code lives 10 minutes. While the claim_calls_live flag is off the test code
// 123456 passes; on, only a code a call said does (MESITA-5688).
//
// Body: { place_id: uuid, code: "123456" }
// Response: { ok: true, outcome: "verified" }
//         | { ok: false, code: "wrong_code", tries_left, error } | { ok: false, code: "expired" | "invalid", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { checkPlaceCode } from "../_shared/business/place-code-check.ts";

serveJson("business-place-code-check", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, code } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, code: "invalid", error: "place_id must be a Mesita place id" }, 400);
  if (typeof code !== "string" || !/^\d{6}$/.test(code.trim())) {
    return json({ ok: false, code: "invalid", error: "The code is six digits" }, 400);
  }

  return await checkPlaceCode(admin, user, placeId, code.trim());
});
