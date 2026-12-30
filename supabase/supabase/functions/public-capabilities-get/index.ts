// Supabase Edge Function — public-capabilities-get (product caller)
//
// MESITA-8177: the switches are gone and this answer is fixed. It stays only
// for pages and builds deployed before that; delete it once none calls it.
//
// GET  →  { ok: true, capabilities: { reservations, payments, card, premier, rewards } }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { CAPABILITIES } from "../_shared/core/capabilities.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";

serveJson("public-capabilities-get", (req) => {
  const ctx = openRequest(req, ["GET"]);
  if (ctx instanceof Response) return Promise.resolve(ctx);
  const res = json({ ok: true, capabilities: CAPABILITIES });
  res.headers.set("Cache-Control", "public, max-age=0, s-maxage=30");
  return Promise.resolve(res);
});
