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
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";

const KINDS = new Set(["purchase", "payment", "finding"]);
/** The table each subject kind names: a resolution is written only for a row that exists. */
const SUBJECT_TABLE: Record<string, string> = { purchase: "wallet_purchases", payment: "wallet_payments", finding: "wallet_reconcile_findings" };

serveJson("admin-money-issue-resolve", async (req) => {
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
  const subject = await ctx.admin.from(SUBJECT_TABLE[kind]).select("id").eq("id", id).maybeSingle();
  if (subject.error) {
    console.error("[admin-money-issue-resolve] subject", subject.error.message);
    return json({ ok: false, error: `subject: ${subject.error.message}` }, 500);
  }
  if (!subject.data) return json({ ok: false, code: "not_found", error: `No ${kind} with that id.` }, 404);
  const { error } = await ctx.admin.from("wallet_money_issue_resolutions")
    .insert({ subject_kind: kind, subject_id: id, note: text, resolved_by: ctx.user.id });
  if (error) {
    if (error.code === "23505") return json({ ok: false, code: "already_resolved", error: "That issue is already resolved." }, 409);
    return json({ ok: false, error: `resolutions: ${error.message}` }, 500);
  }
  console.log("money_issue_resolved", JSON.stringify({ subject_kind: kind, subject_id: id, by: ctx.user.id }));
  return json({ ok: true });
});
