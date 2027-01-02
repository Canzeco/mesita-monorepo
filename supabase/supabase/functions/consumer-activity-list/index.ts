// Supabase Edge Function — consumer-activity-list
//
// RETIRED, kept as an empty answer (Pato, 2027-01-02, MESITA-8234: Social left
// Mesita for the MVP). It was the Social feed: what other guests liked and
// opened. No app in the repo calls it. Phone builds installed before the
// removal still do, so it answers a feed with nothing in it, which they draw
// as "no activity". It reads no table, so it can name nobody. Delete it once
// the oldest installed build is newer than the removal
// (docs/future/social.md).
//
// Body: ignored.
//   → { ok: true, viewer: "member"|"anonymous", items: [], next: null }
// Refusals: 401 `session_invalid` for a broken session.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { consumerOrAnonymousRequest } from "../_shared/core/request.ts";

serveJson("consumer-activity-list", async (req) => {
  const ctx = await consumerOrAnonymousRequest(req);
  if (ctx instanceof Response) return ctx;
  return json({ ok: true, viewer: ctx.user ? "member" : "anonymous", items: [], next: null });
});
