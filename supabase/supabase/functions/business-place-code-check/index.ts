// Supabase Edge Function — business-place-code-check
//
// MESITA-3127. The 6-digit code the claim call said (the check itself is
// _shared/business/place-code-check.ts). Right → the code is
// spent and internal.place_verification_grant writes the guest in (method
// 'phone_code', owner while the seat is free). With an owner there already,
// it asks them and gives no seat (MESITA-7447). Wrong → one of
// five tries is used (counted in the DB, so parallel guesses each pay). A
// code lives 10 minutes. While the claim_calls_live flag is off the test code
// 123456 passes; on, only a code a call said does (MESITA-5688).
//
// MESITA-6467: a verified code that made the caller the owner writes
// claim_verified on their open upgrade flow for this place (found by user and
// place, _shared/premier/upgrade-funnel.ts); no such flow writes nothing.
//
// Body: { place_id: uuid, code: "123456" }
// Response: { ok: true, outcome: "verified" | "asked" }
//         | 409 { ok: false, code: "join_declined" | "join_limit", error }
//         | { ok: false, code: "wrong_code", tries_left, error } | { ok: false, code: "expired" | "invalid", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { checkPlaceCode } from "../_shared/business/place-code-check.ts";
import { afterClaimVerified, upgradeFunnel } from "../_shared/premier/upgrade-funnel.ts";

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

  const res = await checkPlaceCode(admin, user, placeId, code.trim());
  return await afterClaimVerified(upgradeFunnel(admin), res, { userId: user.id, placeId });
});
