// Supabase Edge Function — consumer-person-report
//
// RETIRED (Pato, 2027-01-02, MESITA-8234: Social left Mesita for the MVP). It
// stored a guest's report of the person behind a Social event. A phone build
// installed before the removal can still hold its form, so the function answers
// what it always answered for an event that names no one: 404, nobody to
// report. It never says "sent", because it stores nothing. Reports sent before
// stay on Admin › Reports. Delete it with consumer-activity-list
// (docs/future/social.md).
//
// Body: ignored. → 404 { ok: false, error }. A signed-in guest only.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";

serveJson("consumer-person-report", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  return json({ ok: false, error: "That person is gone" }, 404);
});
