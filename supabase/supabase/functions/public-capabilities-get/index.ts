// Supabase Edge Function — public-capabilities-get (product caller)
//
// MESITA-7724: which of Mesita's five products are on (Admin › Capabilities),
// for a page of mesita.ai that reads no place: /pricing and the links into
// the app. Public and with no input: five booleans anyone may know.
//
// GET  →  { ok: true, capabilities: { reservations, payments, card, premier, rewards } }
//
// A failed read answers 503, never the defaults with a 200: the web keeps its
// last good answer (apps/web-landing/src/lib/site-capabilities.ts).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readCapabilitiesStrict } from "../_shared/core/capabilities.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";

/** Shared caches may hold the answer this long. */
const SHARED_SECONDS = 30;

serveJson("public-capabilities-get", async (req) => {
  const ctx = openRequest(req, ["GET"]);
  if (ctx instanceof Response) return ctx;
  const capabilities = await readCapabilitiesStrict(ctx.admin);
  if (!capabilities) return json({ ok: false, code: "unavailable", error: "Try again in a moment." }, 503);
  const res = json({ ok: true, capabilities });
  res.headers.set("Cache-Control", `public, max-age=0, s-maxage=${SHARED_SECONDS}`);
  return res;
});
