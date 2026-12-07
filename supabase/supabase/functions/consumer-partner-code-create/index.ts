// Supabase Edge Function — consumer-partner-code-create
//
// MESITA-5743, MESITA-6280. Me › Partners' "Generate": any guest taps it,
// joins the program on the way, and gets a code Mesita draws (8 capitals
// and digits, no vowels, no look-alikes) that works for 12 months. Nothing
// is chosen and no Stripe is needed first. One live code per partner; a
// code is Mesita's only once, for ever. The rules are
// _shared/partners/code.ts createPartnerCode. Behind genesis_partners: off,
// 404 not_available. The test guest is refused at the door (it earns nothing).
//
// Body: {}   (anything sent is ignored)
// Response: 200 { ok: true, partner_code: { code, status, created_at, expires_at, ended_at } }
//         | 404 not_available
//         | 409 has_active_code (with partner_code) | partner_deactivated | try_again | no_profile
//         | 503 busy | 500 | 401 signed out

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
