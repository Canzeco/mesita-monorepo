// Supabase Edge Function — consumer-premier-renewal
//
// The Premier subscription's renewal toggle (MESITA-6468) is gone with the
// subscription path (MESITA-6696, MESITA-7304): no Premier is a subscription.
// The door stays so a phone build that still has the toggle gets a clean
// refusal; it reads nothing.
//
// Body: anything
// Response: 404 { ok: false, code: "not_available", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";

serveJson("consumer-premier-renewal", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  return json({ ok: false, code: "not_available", error: "Premier subscriptions aren't available." }, 404);
});
