// Supabase Edge Function — admin-texts-translate
//
// MESITA-7421: the model drafts the Spanish of up to 40 texts for Admin ›
// Translation. It saves nothing: an admin reads each draft and saves it.
// super_admins only. The work is _shared/texts/translate.ts; the model is the
// Enricher's (models_config).
//
// Body: { audience, items: [{ app, key, english (as it stands on the page) }] }
// Response: { ok: true, drafts: [{ app, key, value, problem }] } (problem: why
//           the draft could not be saved as it is, else null)
//         | 400 | 401 signed out | 403 not a super-admin
//         | 502 (the model did not answer)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { translateTextsForAdmin } from "../_shared/texts/translate.ts";

serveJson("admin-texts-translate", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await translateTextsForAdmin(ctx.admin, bodyRes.body);
});
