// Supabase Edge Function — consumer-partner-code-create
//
// MESITA-5743 (Genesis I2, I4). The partners site's "Create your code": a
// partner picks one word; it is stored in capitals and works for 12 months.
// One live code per partner; a word is Mesita's only once, for ever. The
// rules are _shared/partners/code.ts createPartnerCode. Behind
// genesis_partners: off, 404 not_available. The test guest is refused at the
// door (it earns nothing).
//
// Body: { code: string }   (any case; trimmed and upper-cased)
// Response: 200 { ok: true, partner_code: { code, status, created_at, expires_at, ended_at } }
//         | 400 invalid (reason: characters | too_short | too_long)
//         | 403 not_partner | 404 not_available
//         | 409 has_active_code | taken | partner_deactivated | 500 | 401 signed out

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { createPartnerCode } from "../_shared/partners/code.ts";

serveJson("consumer-partner-code-create", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;

  return await createPartnerCode(ctx.admin, ctx.user, bodyRes.body);
});
