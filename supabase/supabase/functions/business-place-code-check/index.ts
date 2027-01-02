// Supabase Edge Function — business-place-code-check
//
// MESITA-3127. The 6-digit code the claim call said (the check itself is
// _shared/business/place-code-check.ts). Right → the code is
// spent and internal.place_verification_grant writes the guest in (method
// 'phone_code', owner while the seat is free). With an owner there already,
// it asks them and gives no seat (MESITA-7447). Wrong → one of
// five tries is used (counted in the DB, so parallel guesses each pay). A
// code lives 10 minutes. Only a code a call said passes, except that while the
// claim_calls_live flag is off a super-admin's test code 123456 does
// (MESITA-5688, MESITA-8225).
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
import { json, serveJson } from "../_shared/core/http.ts";
import { requireBusinessPlace } from "../_shared/business/place-door.ts";
import { checkPlaceCode } from "../_shared/business/place-code-check.ts";
import { afterClaimVerified, upgradeFunnel } from "../_shared/premier/upgrade-funnel.ts";

serveJson("business-place-code-check", async (req) => {
  const ctx = await requireBusinessPlace(req, "invalid");
  if (ctx instanceof Response) return ctx;
  const { admin, user, body, placeId } = ctx;
  const { code } = body;
  if (typeof code !== "string" || !/^\d{6}$/.test(code.trim())) {
    return json({ ok: false, code: "invalid", error: "The code is six digits" }, 400);
  }

  const res = await checkPlaceCode(admin, user, placeId, code.trim());
  return await afterClaimVerified(upgradeFunnel(admin), res, { userId: user.id, placeId });
});
