// Supabase Edge Function — webhook-auth-sms-send
//
// MESITA-3405. Supabase Auth's Send SMS hook: Auth makes the sign-in code
// and calls this instead of texting it itself. We text it through the same
// Twilio Messaging Service Auth used (MESITA-4318: the call path is gone).
// Auth still checks the code. Test OTP numbers never reach the hook.
//
// MESITA-5855: with TWILIO_VERIFY_SERVICE_SID set, the code goes through that
// Twilio Verify Service as a custom code (Twilio picks the sender per
// country); without it, the Messaging Service texts it. Each accepted text
// is one row of sign_in_sms_deliveries, whose status Twilio then reports to
// webhook-twilio-sms-status.
//
// Caller: Supabase Auth only, signed with SEND_SMS_HOOK_SECRET (Standard
// Webhooks). Body: { user: { phone, new_phone, ... }, sms: { otp, phone } }.
// sms.phone is the number the code goes to (MESITA-6413): on a phone being
// added or changed (MESITA-5295: a Google or email guest verifying a number,
// PUT /user) it is the NEW number, also user.new_phone; user.phone is the old
// one, or blank. Auth sends no sms_type (hookTargetPhone).
// Response: always 200: {} | { error: { http_code, message } } — Auth shows the message.
// http_code: 405 (not POST) · 500 (no SEND_SMS_HOOK_SECRET, env or hash
// key) · 413 (body over 64 KB) · 401 bad signature · 400 (bad body, no
// phone, code not 4-10 digits) · 409 replayed webhook-id · 403 country not
// allowed · 429 a limit · 422 / 502 Twilio refused (4xx) / failed.
// MESITA-5758: every code first takes a slot of sign_in_codes_per_phone_hour
// for the number it goes to (Admin › Etcetera); refused, no SMS and a 429
// saying when to try again (_shared/consumers/sign-in-code.ts).
// MESITA-6174: only allowed countries are texted, within a daily count for
// everyone (sign_in_codes_per_day); a repeated webhook-id is refused.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readTextCapped, serveJson } from "../_shared/core/http.ts";
import { adminClient, readEFEnv } from "../_shared/core/auth.ts";
import { limitHashKey, limitSubjectHash, limitTake } from "../_shared/core/limits.ts";
import {
  deliverSignInCode,
  hookReplayed,
  hookTargetPhone,
  recordSignInDelivery,
  sendSignInSms,
  SIGN_IN_DAILY_KEY,
  SIGN_IN_LIMIT_KEY,
  verifyHookSignature,
} from "../_shared/consumers/sign-in-code.ts";

// Auth's hook body is a phone and a code; anything past this is not ours.
const MAX_BODY_BYTES = 64 * 1024;

// Auth reads a hook's error only from a 200: any other status becomes a bare
// "Unexpected status code returned from hook" (MESITA-3406). The real status
// rides in http_code.
function hookError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: { http_code: status, message } }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

serveJson("webhook-auth-sms-send", async (req) => {
  if (req.method !== "POST") return hookError(405, "POST only");
  const secret = Deno.env.get("SEND_SMS_HOOK_SECRET");
  if (!secret) return hookError(500, "SMS hook is not configured");
  const raw = await readTextCapped(req, MAX_BODY_BYTES);
  if (raw === null) return hookError(413, "Hook body too large");
  if (!(await verifyHookSignature(secret, req.headers, raw))) return hookError(401, "Bad hook signature");

  let payload: {
    user?: { phone?: unknown; new_phone?: unknown; phone_change?: unknown };
    sms?: { otp?: unknown; phone?: unknown; sms_type?: unknown };
  };
  try {
    payload = JSON.parse(raw);
  } catch {
    return hookError(400, "Bad hook body");
  }
  const phone = hookTargetPhone(payload);
  const code = typeof payload.sms?.otp === "string" ? payload.sms.otp : null;
  if (!phone || !code || !/^\d{4,10}$/.test(code)) return hookError(400, "Hook body has no phone or code");

  const envRes = readEFEnv();
  if (!envRes.ok) return hookError(500, "Server misconfigured");

  // MESITA-5758: the number's slot of sign_in_codes_per_phone_hour first.
  const admin = adminClient(envRes.env);
  // MESITA-6174: Auth sends each call once; a repeated webhook-id is a replay.
  if (await hookReplayed(admin, req.headers.get("webhook-id"))) return hookError(409, "This hook call was already handled");
  // MESITA-5905: both counts are keyed on PHONE_HASH_KEY; unset, the take
  // throws MissingHashKeyError and deliverSignInCode sends no code (500).
  const outcome = await deliverSignInCode(phone, code, {
    take: async (to) => limitTake(admin, SIGN_IN_LIMIT_KEY, await limitSubjectHash(limitHashKey(), to)),
    takeDaily: async () => limitTake(admin, SIGN_IN_DAILY_KEY, await limitSubjectHash(limitHashKey(), "sign-in-codes-all")),
    send: (to, otp) => sendSignInSms(to, otp),
    record: (delivery) => recordSignInDelivery(admin, delivery),
    log: (line) => (line.outcome === "sent" ? console.log : console.error)(JSON.stringify(line)),
  });
  if (!outcome.ok) return hookError(outcome.status, outcome.message);
  return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
});
