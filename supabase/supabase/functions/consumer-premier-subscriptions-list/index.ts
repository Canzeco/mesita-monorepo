// Supabase Edge Function — consumer-premier-subscriptions-list
//
// Me › Plan's Premier list (MESITA-6473) is gone with the subscription path
// (MESITA-6696, MESITA-7304): no Premier is a subscription. The door stays
// so a phone build that still reads it draws nothing; it reads nothing.
//
// Body: {}
// Response: { ok: true, enabled: false, subscriptions: [] }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";

serveJson("consumer-premier-subscriptions-list", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  return json({ ok: true, enabled: false, subscriptions: [] });
});
