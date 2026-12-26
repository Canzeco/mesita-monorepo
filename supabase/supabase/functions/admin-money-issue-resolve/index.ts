// Supabase Edge Function — admin-money-issue-resolve
//
// MESITA-5413: Admin › Money issues "Mark resolved". Records who resolved a
// purchase, payment or reconcile finding and why; the list hides it from then
// on. Changes no money and no wallet status. super_admins only.
//
// Body: { subject_kind: "purchase" | "payment" | "finding", subject_id: uuid, note: string (1–500) }
// Response: { ok: true }
// Errors: 400 bad_request · 400 note_required · 404 not_found (no such purchase,
//   payment or finding) · 409 already_resolved · 500 on a database failure

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { resolveMoneyIssue } from "../_shared/admin/money-issue-resolve.ts";

serveJson("admin-money-issue-resolve", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await resolveMoneyIssue(ctx.admin, ctx.user.id, bodyRes.body);
});
