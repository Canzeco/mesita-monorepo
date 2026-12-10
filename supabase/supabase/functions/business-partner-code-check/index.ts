// Supabase Edge Function — business-partner-code-check
//
// MESITA-5716 (Genesis I2). Business Console › Premier checks a partner code
// while the owner types it. The check is _shared/partners/code.ts; it writes
// nothing to any purchase.
//
// MESITA-6554: the place keeps its code. With `save: true` (and place_id) a
// code that checks ok is saved for the place (answer adds `saved`); with
// `remove: true` the saved code is removed ({ ok: true, removed: true }).
// Both are the owner's (403 owner_only). _shared/partners/saved-code.ts.
//
// Body: { code: string, place_id?: uuid, list_cents?: number[], save?: true }
//     | { place_id: uuid, remove: true }
// Response: 200 { ok: true, code: "ok", partner_code, discount_percent, prices, saved? }
//         | 200 { ok: true, removed: true }
//         | 200 { ok: false, code: "not_found" | "expired" | "own_code", error, message: { en, es } }
//         | 429 { ok: false, code: "limit", retry_at, error, message: { en, es } }
//         | 400 { ok: false, code: "invalid", error } | 401 signed out | 403 google_only

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { answerBusinessPartnerCode } from "../_shared/partners/saved-code.ts";

serveJson("business-partner-code-check", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;

  return await answerBusinessPartnerCode(ctx.admin, ctx.user, bodyRes.body);
});
