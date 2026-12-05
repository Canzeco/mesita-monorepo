// Supabase Edge Function — webhook-twilio-sms-status
//
// MESITA-5855. Twilio tells us what became of each sign-in text, and the
// status lands on its row of public.sign_in_sms_deliveries (written by
// webhook-auth-sms-send when Twilio accepted it), so an agent counts
// delivered, undelivered and failed per country with one SELECT, no Twilio
// credentials. Two callers, both Twilio:
//   · the Messaging Service's per-text StatusCallback (form body);
//   · the Verify Service's Event Streams webhook sink (JSON CloudEvents),
//     which MESITA-5913 creates when it switches Verify on.
// The gate is X-Twilio-Signature with TWILIO_AUTH_TOKEN over the public URL
// (SUPABASE_URL/functions/v1/webhook-twilio-sms-status plus Twilio's query),
// so verify_jwt = false: Twilio holds no Supabase JWT.
//
// Answers: 405 · 413 body_too_large · 503 not_configured (no auth token) ·
// 403 bad_signature · 400 bad_body · 200 {ok:true, updated, ignored}.
// A row it does not know (a text that was not a sign-in code) is ignored.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { adminClient, readEFEnv } from "../_shared/core/auth.ts";
import { smsStatusCallbackUrl } from "../_shared/consumers/sign-in-code.ts";
import {
  type DeliveryUpdate,
  messagingUpdates,
  verifyEventUpdates,
  verifyTwilioRequest,
} from "../_shared/consumers/sign-in-sms-status.ts";

const MAX_BODY_BYTES = 64 * 1024;

serveJson("webhook-twilio-sms-status", async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  const envRes = readEFEnv();
  if (!envRes.ok) return envRes.response;
  const token = (Deno.env.get("TWILIO_AUTH_TOKEN") ?? "").trim();
  const base = smsStatusCallbackUrl(envRes.env.url);
  if (!token || !base) return json({ ok: false, code: "not_configured", error: "Twilio isn't set up on this server" }, 503);

  if (Number(req.headers.get("content-length") ?? "0") > MAX_BODY_BYTES) {
    return json({ ok: false, code: "body_too_large", error: "Body over 64 KB" }, 413);
  }
  const raw = await req.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    return json({ ok: false, code: "body_too_large", error: "Body over 64 KB" }, 413);
  }

  const isForm = (req.headers.get("content-type") ?? "").includes("application/x-www-form-urlencoded");
  const url = base + new URL(req.url).search;
  if (!(await verifyTwilioRequest(token, url, req.headers.get("x-twilio-signature"), raw, isForm))) {
    return json({ ok: false, code: "bad_signature", error: "Bad signature" }, 403);
  }

  let updates: DeliveryUpdate[];
  if (isForm) {
    updates = messagingUpdates(new URLSearchParams(raw));
  } else {
    try {
      updates = verifyEventUpdates(JSON.parse(raw));
    } catch {
      return json({ ok: false, code: "bad_body", error: "Body is not JSON" }, 400);
    }
  }

  const admin = adminClient(envRes.env);
  let updated = 0;
  for (const u of updates) {
    const { data, error } = await admin.rpc("sign_in_sms_delivery_status", {
      p_sid: u.sid,
      p_status: u.status,
      p_error: u.errorCode,
    });
    if (error) {
      // A 500 makes Twilio retry; the row is only a count, so log and go on.
      console.error(JSON.stringify({ fn: "webhook-twilio-sms-status", outcome: "status_failed", sid: u.sid, error: error.message }));
      continue;
    }
    if (data === true) updated++;
  }
  console.log(JSON.stringify({ fn: "webhook-twilio-sms-status", outcome: "ok", updates: updates.length, updated }));
  return json({ ok: true, updated, ignored: updates.length - updated });
});
