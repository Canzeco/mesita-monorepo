// Supabase Edge Function — business-partner-code-check
//
// MESITA-5716 (Genesis I2). Business Console › Premier checks a partner code
// while the owner types it. The check is _shared/partners/code.ts; it writes
// nothing to any purchase.
//
// Body: { code: string, place_id?: uuid }   (any case; trimmed and upper-cased)
// Response: 200 { ok: true, code: "ok", partner_code, discount_percent }
//         | 200 { ok: false, code: "not_found" | "expired" | "own_code", error, message: { en, es } }
//         | 429 { ok: false, code: "limit", retry_at, error, message: { en, es } }
//         | 400 { ok: false, code: "invalid", error } | 401 signed out | 403 google_only

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { answerPartnerCodeCheck } from "../_shared/partners/code.ts";

serveJson("business-partner-code-check", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;

  return await answerPartnerCodeCheck(ctx.admin, ctx.user, bodyRes.body, "business-partner-code-check");
});
