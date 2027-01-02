// Supabase Edge Function — consumer-go-code-send
//
// MESITA-8275: Mesita Go's Reservations door asks for a sign-in code by text.
// For Go's own server only (x-go-secret), while `go_reservations` is on. The
// visitor's address takes a slot first, then Supabase Auth sends the code as
// for any sign-in: webhook-auth-sms-send keeps its own fences (the country,
// the number's hour, everyone's day). Go checks the code with Auth itself.
//
// Body: { phone: "+528112345678" }
// Response: { ok: true }
//   400 phone_invalid · address_unknown   403 go_refused   409 closed
//   429 go_limit, with retry_at
//   else Auth's refusal, { ok: false, code, error }, with Auth's status: the
//   sentences are packages/place-profile/src/lib/phone-sign-in.ts's.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { sendGoCode } from "../_shared/consumers/go-code.ts";

serveJson("consumer-go-code-send", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<{ phone?: unknown }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await sendGoCode(ctx, req, bodyRes.body.phone);
});
