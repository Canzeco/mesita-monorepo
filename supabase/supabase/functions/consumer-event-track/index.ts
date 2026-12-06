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
// second, uncounted name — add here first, then use it.
//
// Auth: every instrumented screen sits behind (shell)/layout.tsx's auth
// wall already, so this requires a session like the rest of consumer-web.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { nonBlank } from "../_shared/core/input.ts";

import { ALLOWED_EVENTS, missingBillOfferField, storedPayload } from "./events.ts";

type Body = { event?: unknown; payload?: Record<string, unknown> };

serveJson("consumer-event-track", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const event = nonBlank(bodyRes.body.event) ?? "";
  if (!ALLOWED_EVENTS.has(event)) {
    return json({ ok: false, error: `Unknown event: ${event}` }, 400);
  }
  const payload = storedPayload(bodyRes.body.payload);
  const missing = missingBillOfferField(event, payload);
  if (missing) return json({ ok: false, error: `${event} needs ${missing}` }, 400);

  const { error } = await admin.from("consumer_analytics_events").insert({
    consumer_id: user.id,
    event,
    payload,
  });
  if (error) {
    return json({ ok: false, error: `track_insert: ${error.message}` }, 500);
  }

  return json({ ok: true });
});
