// Supabase Edge Function — admin-web-resolve-money-issue
//
// MESITA-5413: Admin › Money issues "Mark resolved". Records who resolved a
// purchase, payment or reconcile finding and why; the list hides it from then
// on. Changes no money and no wallet status. super_admins only.
//
// Body: { subject_kind: "purchase" | "payment" | "finding", subject_id: uuid, note: string (1–500) }
// Response: { ok: true }
// Errors: 400 bad_request · 400 note_required · 409 already_resolved

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";

const KINDS = new Set(["purchase", "payment", "finding"]);

serveJson("admin-web-resolve-money-issue", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { subject_kind: kind, subject_id: id, note } = bodyRes.body;
  if (typeof kind !== "string" || !KINDS.has(kind) || !isUuid(id)) {
    return json({ ok: false, code: "bad_request", error: "subject_kind must be purchase, payment or finding, and subject_id an id" }, 400);
  }
  const text = typeof note === "string" ? note.trim() : "";
  if (text.length < 1 || text.length > 500) {
    return json({ ok: false, code: "note_required", error: "Write a note (up to 500 characters) saying how it was resolved." }, 400);
  }
  const { error } = await ctx.admin.from("wallet_money_issue_resolutions")
    .insert({ subject_kind: kind, subject_id: id, note: text, resolved_by: ctx.user.id });
  if (error) {
    if (error.code === "23505") return json({ ok: false, code: "already_resolved", error: "That issue is already resolved." }, 409);
    return json({ ok: false, error: `resolutions: ${error.message}` }, 500);
  }
  console.log("money_issue_resolved", JSON.stringify({ subject_kind: kind, subject_id: id, by: ctx.user.id }));
  return json({ ok: true });
});
