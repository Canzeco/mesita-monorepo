// Supabase Edge Function — webhook-elevenlabs-post-call
//
// MESITA-3618: how a reservation call ENDS. ElevenLabs posts here when a
// conversation finishes (post_call_transcription) or when an outbound call
// never connected (call_initiation_failure: busy / no-answer). The engine
// (internal-reservation-call-place) only places calls and saves the
// conversation id; this door finds the ticket and leg by that id — the place
// call (a1), the guest call (a2), the cancellation notice or the reminder —
// and applies the outcome through _shared/reservations/reservation-call-outcome.ts, the
// same door the retry cron uses for a call still owed, read once per sweep.
//
// Auth: verify_jwt = false — ElevenLabs holds no Supabase JWT. The gate is
// ElevenLabs' HMAC: `ElevenLabs-Signature: t=<secs>,v0=<hex>` over
// `${t}.${rawBody}`; older than 30 min is refused. The secret is the
// workspace webhook's: ELEVENLABS_WEBHOOK_SECRET, or the one the sync saved
// when it created the webhook (MESITA-5565), kept in Vault as
// elevenlabs_post_call_webhook_secret (MESITA-5623).
// With neither this door answers 503 and changes nothing — the cron's one
// read per owed call settles everything meanwhile. A request with no
// readable signature header is refused before the database is read
// (MESITA-5620).
//
// Registration is repo-owned (MESITA-5565): sync mode "webhook" points the
// workspace at this URL with the two events above. Every request past the
// size check is counted in webhook_receipts (accepted, not_configured,
// config_read_failed, bad_signature, stale_event); Admin › API health reads it.
//
// Answers: 405 (with `door`, the version sync-agents.sh waits for) · 503
// not_configured / config_read_failed · 413 body_too_large · 400
// bad_signature / stale_event / bad JSON · 200 {ok, ignored} for an event
// type or a conversation that owes nothing (inbound a3/a4 calls, audio
// events, a second delivery) · 200 {ok, applied} · 500 on a database failure
// (ElevenLabs retries; the cron is the net either way).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { adminClient, readEFEnv } from "../_shared/core/auth.ts";
import {
  cleanConversationId,
  INITIATION_FAILURE,
  readConversation,
} from "../_shared/reservations/reservation-call-outcome.ts";
import {
  applyPostCallEvent,
  postCallGate,
  postCallMethodNotAllowed,
  recordReceipt,
  refusePostCall,
} from "../_shared/reservations/call-webhook.ts";

// A transcript of a long call is big; anything past this is not ours.
const MAX_BODY_BYTES = 5 * 1024 * 1024;

serveJson("webhook-elevenlabs-post-call", async (req) => {
  if (req.method !== "POST") return postCallMethodNotAllowed();

  const envRes = readEFEnv();
  if (!envRes.ok) return envRes.response;
  const admin = adminClient(envRes.env);

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return json({ ok: false, code: "body_too_large" }, 413);
  const raw = await req.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    return json({ ok: false, code: "body_too_large" }, 413);
  }

  const gate = await postCallGate(admin, raw, req.headers.get("elevenlabs-signature"), Math.floor(Date.now() / 1000));
  recordReceipt(admin, gate.ok ? "accepted" : gate.code);
  if (!gate.ok) return refusePostCall(gate);

  let event: { type?: unknown; data?: Record<string, unknown> };
  try {
    event = JSON.parse(raw);
  } catch {
    return json({ ok: false, error: "Invalid JSON" }, 400);
  }
  const type = typeof event?.type === "string" ? event.type : "";
  if (type !== "post_call_transcription" && type !== "call_initiation_failure") {
    return json({ ok: true, ignored: "event_type", type });
  }
  const conversationId = cleanConversationId(event.data?.conversation_id);
  if (!conversationId) return json({ ok: true, ignored: "no_conversation_id" });

  const result = type === "call_initiation_failure" ? INITIATION_FAILURE : readConversation(event.data);
  if (!result.final) return json({ ok: true, ignored: "not_final", status: result.status });

  return applyPostCallEvent(admin, envRes.env, type, conversationId, result, event.data);
});
