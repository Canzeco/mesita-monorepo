// Supabase Edge Function — consumer-partner-code-create
//
// MESITA-5743, MESITA-6280, MESITA-6740. Me › Referrals' "Create my code":
// any guest types the code they want (3 to 6 letters, stored in capitals, so
// PATO and pato are one code), joins the program on the way, and gets it for
// 12 months. With check: true it only answers whether the code is free, as
// the guest types. An app that sends no code gets one drawn (6 consonants).
// No Stripe is needed first. One live code per partner; a code is Mesita's
// only once, for ever. The rules are _shared/partners/code-create.ts
// createPartnerCode. Behind genesis_partners: off, 404 not_available. The
// test guest is refused at the door (it earns nothing).
//
// Body: { code?: string, check?: true }
// Response: 200 { ok: true, partner_code: { code, status, created_at, expires_at, ended_at } }
//         | 200 { ok: true, code, available }   (check)
//         | 400 bad_code | 404 not_available
//         | 409 code_taken | has_active_code (with partner_code) | partner_deactivated | try_again | no_profile
//         | 503 busy | 500 | 401 signed out

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { createPartnerCode } from "../_shared/partners/code-create.ts";

serveJson("consumer-partner-code-create", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;

  return await createPartnerCode(ctx.admin, ctx.user, bodyRes.body);
});
