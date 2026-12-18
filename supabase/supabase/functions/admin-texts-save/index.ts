// Supabase Edge Function — admin-texts-save
//
// MESITA-7421: Admin › Translation saves the texts an admin changed, all of
// them or none. A text must keep its slots, its currency and, in a
// translation, the words that stay English. super_admins only. The work is
// _shared/texts/admin-texts.ts.
//
// Body: { audience, changes: [{ app, key, language: "en" | "es-MX",
//         value: string | null (null gives the repo's text back),
//         savedAt: string | null (as the page read it) }] }
// Response: { ok: true, rows } (as admin-texts-get, after the save)
//         | 400 bad_text { app, key, language } (nothing saved) | 400
//         | 401 signed out | 403 not a super-admin
//         | 409 config_conflict (a text changed since the page read it)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { saveTextsForAdmin } from "../_shared/texts/admin-texts.ts";

serveJson("admin-texts-save", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await saveTextsForAdmin(ctx.admin, ctx.user.id, bodyRes.body);
});
