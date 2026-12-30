// Supabase Edge Function — consumer-texts-get
//
// MESITA-7421: the texts a guest app shows, in every language: the repo's
// first version with what an admin changed in Admin › Translation over it,
// and the place screen's. Nobody signs in for it, since the sign-in screen has
// text too; the answer names no guest. The work is _shared/texts/texts.ts.
//
// Mesita Wallet (MESITA-8178) also gets Mesita App's (`phone`), which it draws,
// with its own few sentences (`wallet`) to say over them.
//
// Body: { app: "phone" | "wallet" | "web" | "go", version?: string } (version: the one held)
// Response: { ok: true, version, texts: { [app]: { en: { [key]: text }, "es-MX" }, place: {...} } }
//         | { ok: true, version, unchanged: true } when `version` is current
//         | 400 (no such app) | 500 (the app keeps the texts it has)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { jsonError, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { type TextApp, textsAnswer } from "../_shared/texts/texts.ts";

const APPS: Record<string, readonly TextApp[]> = {
  phone: ["phone", "place"],
  wallet: ["phone", "wallet", "place"],
  web: ["web", "place"],
  go: ["go"],
};

serveJson("consumer-texts-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<{ app?: unknown; version?: unknown }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { app, version } = bodyRes.body;
  const apps = typeof app === "string" && Object.hasOwn(APPS, app) ? APPS[app] : null;
  if (!apps) return jsonError("app must be phone, wallet, web or go", 400);
  return await textsAnswer(ctx.admin, apps, version);
});
