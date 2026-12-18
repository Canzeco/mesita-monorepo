// Supabase Edge Function — consumer-texts-get
//
// MESITA-7421: the texts the guest app shows, in every language: the repo's
// first version with what an admin changed in Admin › Translation over it,
// and the place screen's. Nobody signs in for it, since the sign-in screen has
// text too; the answer names no guest. The work is _shared/texts/texts.ts.
//
// Body: { app: "phone" | "web", version?: string } (version: the one held)
// Response: { ok: true, version, texts: { [app]: { en: { [key]: text }, "es-MX" }, place: {...} } }
//         | { ok: true, version, unchanged: true } when `version` is current
//         | 400 (no such app) | 500 (the app keeps the texts it has)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { jsonError, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { textsAnswer } from "../_shared/texts/texts.ts";

serveJson("consumer-texts-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<{ app?: unknown; version?: unknown }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { app, version } = bodyRes.body;
  if (app !== "phone" && app !== "web") return jsonError("app must be phone or web", 400);
  return await textsAnswer(ctx.admin, [app, "place"], version);
});
