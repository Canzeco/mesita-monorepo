// Supabase Edge Function — consumer-event-track
//
// MESITA-1387: the consumer app has zero instrumentation, so every IA call
// (the tabs, the nav restructure) was decided on taste.
// This is the whole pipeline — no vendor account, no key, nothing an agent
// would have to create — a row in consumer_analytics_events per call.
//
// Fire-and-forget by design: the client never awaits this meaningfully and
// a failure here must never surface to the guest, so this EF stays a plain
// insert with no side effects and no downstream reads.
//
// Body: { event, payload? }. `event` is checked against a fixed allowlist
// so a typo or a rename on the client can't silently start writing a
// second, uncounted name — add here first (_shared/consumers/event-track.ts), then use it.
// `payload` keeps scalar values only (strings cut to 256), at most 2 KB.
// Answer: { ok: true }. Refusals: 400 `unknown_event` · `payload_too_big` ·
// a bill-offer event missing a field (no code); 500 with a request_id.
//
// Auth: a signed-in guest (requireConsumerRequest). Callers: the phone
// app's lib/track.ts and features/pay/voucher-api.ts, both fire-and-forget.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";

import { ALLOWED_EVENTS, missingBillOfferField, payloadTooBig, storedPayload } from "../_shared/consumers/event-track.ts";

type Body = { event?: unknown; payload?: unknown };

serveJson("consumer-event-track", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const event = typeof bodyRes.body.event === "string" ? bodyRes.body.event.trim() : "";
  if (!ALLOWED_EVENTS.has(event)) {
    return json({ ok: false, code: "unknown_event", error: "Unknown event" }, 400);
  }
  const payload = storedPayload(bodyRes.body.payload);
  if (payloadTooBig(payload)) return json({ ok: false, code: "payload_too_big", error: "payload is too large" }, 400);
  const missing = missingBillOfferField(event, payload);
  if (missing) return json({ ok: false, error: `${event} needs ${missing}` }, 400);

  const { error } = await admin.from("consumer_analytics_events").insert({
    consumer_id: user.id,
    event,
    payload,
  });
  if (error) {
    return failWithRequestId("consumer-event-track", "Couldn't record that. Try again.", error, { step: "track_insert" });
  }

  return json({ ok: true });
});
