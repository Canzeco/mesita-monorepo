// Supabase Edge Function — service-texts-get
//
// MESITA-7449: the texts the waiter page shows, in every language: the repo's
// first version with what an admin changed in Admin › Translation over it.
// Nobody signs in for it, since the page has text before the scan; the answer
// names no place and no guest. The work is _shared/texts/texts.ts.
//
// Body: { version?: string } (the version held)
// Response: { ok: true, version, texts: { service: { en: { [key]: text }, "es-MX" } } }
//         | { ok: true, version, unchanged: true } when `version` is current
//         | 500 (the page keeps the texts it has)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { textsAnswer } from "../_shared/texts/texts.ts";

serveJson("service-texts-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<{ version?: unknown }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await textsAnswer(ctx.admin, ["service"], bodyRes.body.version);
});
