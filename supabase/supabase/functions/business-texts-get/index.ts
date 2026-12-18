// Supabase Edge Function — business-texts-get
//
// MESITA-7421: the texts the Business Console shows, in every language: the
// repo's first version with what an admin changed in Admin › Translation over
// it, and the place screen's. Nobody signs in for it, since the sign-in page
// has text too; the answer names no place. The work is _shared/texts/texts.ts.
//
// Body: { version?: string } (the version held)
// Response: { ok: true, version, texts: { business: { en: { [key]: text }, "es-MX" }, place: {...} } }
//         | { ok: true, version, unchanged: true } when `version` is current
//         | 500 (the app keeps the texts it has)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { textsAnswer } from "../_shared/texts/texts.ts";

serveJson("business-texts-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<{ version?: unknown }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await textsAnswer(ctx.admin, ["business", "place"], bodyRes.body.version);
});
