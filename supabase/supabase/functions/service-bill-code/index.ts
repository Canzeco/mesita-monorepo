// Supabase Edge Function — service-bill-code
//
// MESITA-5773 (Genesis E1 point 3, E2 step 2): the waiter types their waiter
// code on the bill. Behind the flag `waiter_codes`. The scan token is checked
// first, like every service door, and only then the flag (MESITA-5933), so a
// caller with no token learns nothing about the flag. The code is hashed with
// the server's key (waiterCodeHash, the owner's side's own) and checked by
// waiter_code_check under the bill's lock. A code that matches tells the
// place (tellPlace), so an open Monitor shows the waiter at once.
//
// Body: { bill_id, place_id, staff_token, code }   code: the 4 digits
// Response: { ok: true, outcome: matched | already, code_step: "done", waiter_name }
//   400 bad_request · 403 scan_needed | forbidden · 404 gone | not_available
//   (the flag is off) · 409 wrong_code (+tries_left) | wrong_code_limit (the
//   try that reached waiter_code_wrong_tries_per_checkout ended the checkout,
//   stored reason wrong_code_limit, one hit in the Limits log) | no_codes |
//   accepted | ended · 500 (the flag or the bill could not be read)
//   A wrong code, a disabled code and another place's code answer the same
//   wrong_code. The code is never logged or answered.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { billCodeDoor } from "../_shared/bills/pay-bill.ts";

serveJson("service-bill-code", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;

  try {
    const r = await billCodeDoor(admin, env.serviceKey, bodyRes.body, Date.now());
    return json(r.body, r.status);
  } catch (err) {
    return failWithRequestId("service-bill-code", "Couldn't check the code. Try again.", err);
  }
});
