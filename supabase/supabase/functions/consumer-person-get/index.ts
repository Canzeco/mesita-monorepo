// Supabase Edge Function — consumer-person-get
//
// RETIRED, kept as an empty answer (Pato, 2027-01-02, MESITA-8234: Social left
// Mesita for the MVP). It was the person page: one guest and everything they
// liked and opened. Phone builds installed before the removal can still open
// it from a feed row they already hold, so it answers that nobody is there. It
// reads no table. Delete it with consumer-activity-list (docs/future/social.md).
//
// Body: ignored, but for `fill` (the old page's next cards).
//   → { ok: true, person: null, items: [] }, or { ok: true, places: [] } for a fill
// A signed-in guest only.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";

serveJson("consumer-person-get", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonOr<{ fill?: unknown }>(req, {});
  if (body.fill !== undefined) return json({ ok: true, places: [] });
  return json({ ok: true, person: null, items: [] });
});
