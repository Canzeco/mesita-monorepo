// Admin › Money issues "Mark resolved" (MESITA-5413), served by
// admin-money-issue-resolve (moved out of its index.ts, MESITA-7827).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";

const KINDS = new Set(["purchase", "payment", "finding"]);
/** The table each subject kind names: a resolution is written only for a row that exists. */
const SUBJECT_TABLE: Record<string, string> = { purchase: "wallet_purchases", payment: "wallet_payments", finding: "wallet_reconcile_findings" };

export async function resolveMoneyIssue(admin: SupabaseClient, userId: string, body: Record<string, unknown>): Promise<Response> {
  const { subject_kind: kind, subject_id: id, note } = body;
  if (typeof kind !== "string" || !KINDS.has(kind) || !isUuid(id)) {
    return json({ ok: false, code: "bad_request", error: "subject_kind must be purchase, payment or finding, and subject_id an id" }, 400);
  }
  const text = typeof note === "string" ? note.trim() : "";
  if (text.length < 1 || text.length > 500) {
    return json({ ok: false, code: "note_required", error: "Write a note (up to 500 characters) saying how it was resolved." }, 400);
  }
  const subject = await admin.from(SUBJECT_TABLE[kind]).select("id").eq("id", id).maybeSingle();
  if (subject.error) {
    console.error("[admin-money-issue-resolve] subject", subject.error.message);
    return json({ ok: false, error: `subject: ${subject.error.message}` }, 500);
  }
  if (!subject.data) return json({ ok: false, code: "not_found", error: `No ${kind} with that id.` }, 404);
  const { error } = await admin.from("wallet_money_issue_resolutions")
    .insert({ subject_kind: kind, subject_id: id, note: text, resolved_by: userId });
  if (error) {
    if (error.code === "23505") return json({ ok: false, code: "already_resolved", error: "That issue is already resolved." }, 409);
    return json({ ok: false, error: `resolutions: ${error.message}` }, 500);
  }
  console.log("money_issue_resolved", JSON.stringify({ subject_kind: kind, subject_id: id, by: userId }));
  return json({ ok: true });
}
