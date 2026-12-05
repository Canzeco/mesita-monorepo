// Supabase Edge Function — service-bill-code
//
// MESITA-5773 (Genesis E1 point 3, E2 step 2): the waiter types their waiter
// code on the bill. Behind the flag `waiter_codes`. The scan token is checked
// like every service door; the code is hashed with the server's key
// (waiterCodeHash, the owner's side's own) and checked by waiter_code_check
// under the bill's lock.
//
// Body: { bill_id, place_id, staff_token, code }   code: the 4 digits
// Response: { ok: true, outcome: matched | already, code_step: "done", waiter_name }
//   400 bad_request · 403 scan_needed | forbidden · 404 gone | not_available
//   (the flag is off) · 409 wrong_code (+tries_left) | wrong_code_limit (the
//   try that reached waiter_code_wrong_tries_per_checkout ended the checkout,
//   stored reason wrong_code_limit, one hit in the Limits log) | no_codes |
//   accepted | ended
//   A wrong code, a disabled code and another place's code answer the same
//   wrong_code. The code is never logged or answered.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { flagOn } from "../_shared/core/flags.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { billRefusal, billStaff, checkBillCode, isWaiterCode } from "../_shared/bills/pay-bill.ts";

serveJson("service-bill-code", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  if (!isUuid(body.bill_id)) return json({ ok: false, code: "bad_request", error: "That is not a bill" }, 400);
  if (!isWaiterCode(body.code)) return json({ ok: false, code: "bad_request", error: "Type the 4-digit code" }, 400);

  try {
    if (!(await flagOn(admin, "waiter_codes"))) {
      const off = billRefusal({ code: "not_available" });
      return json(off.body, off.status);
    }
    const staff = await billStaff(env.serviceKey, body, Date.now());
    if (!staff) return json({ ok: false, code: "scan_needed", error: "Scan the guest's QR again" }, 403);
    const r = await checkBillCode(admin, env.serviceKey, body.bill_id, staff.placeId, body.code, Date.now());
    return json(r.body, r.status);
  } catch (err) {
    return failWithRequestId("service-bill-code", "Couldn't check the code. Try again.", err);
  }
});
