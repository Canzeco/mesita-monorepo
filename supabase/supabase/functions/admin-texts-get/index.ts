// Supabase Edge Function — admin-texts-get
//
// MESITA-7421: Admin › Translation reads every text of one side's apps, in
// English and Spanish. super_admins only. The work is
// _shared/texts/admin-texts.ts.
//
// Body: { audience: "consumers" | "guest" | "wallet" | "business" | "service" | "go" }
// Response: { ok: true, rows: [{ app, key, en, es, ownEnglish, englishChanged }] }
//   en, es: { value (on screen), original (the repo's), savedAt (null when no
//   admin changed it) }; original is null where a language has no such form.
//   ownEnglish false: a plural form only Spanish has, shown beside English's.
//         | 400 | 401 signed out | 403 not a super-admin

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listTextsForAdmin } from "../_shared/texts/admin-texts.ts";

serveJson("admin-texts-get", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await listTextsForAdmin(ctx.admin, bodyRes.body);
});
