// The waiter's side of the handshake: receive, unreceive, cancel, received
// (service-bill-close, MESITA-5448). The caller has checked the staff token
// and that the bill is this place's.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { callTabRpc } from "./tab.ts";
import { billRefusal, type BillRow, endTicket } from "./pay-bill.ts";
import { tellPlace } from "../business/place-live.ts";
import { runInBackground } from "../core/background.ts";
import { billPaidBy, sendBillPaidPush } from "./bill-paid-push.ts";
import type { VisitCancelReason } from "../tickets/catalog.ts";

/** The reasons a waiter picks when they cancel a checkout (MESITA-5777):
 *  the waiter's six of the catalog's VISIT_CANCEL_REASONS. The system's
 *  reasons (timed_out, wrong_code_limit, …) are never the waiter's to send. */
export const WAITER_CANCEL_REASONS = [
  "not_same_person",
  "wrong_amount",
  "guest_left",
  "technical_problem",
  "guest_asked",
  "other",
] as const satisfies readonly VisitCancelReason[];

export type WaiterCancelReason = (typeof WAITER_CANCEL_REASONS)[number];

/** The longest note a waiter may add, in characters (pay_bills.cancel_note). */
export const CANCEL_NOTE_MAX = 140;

/** A cancel's `reason` and `note`, read from the body (MESITA-5777). Both are
 *  optional: a cancel with neither stores waiter_cancelled. The note is plain
 *  text: trimmed, every run of whitespace (line breaks too) one space, any
 *  other control character refused; blank is none, and it needs a reason.
 *  Pure. */
export function cancelWhy(
  body: Record<string, unknown>,
): { ok: true; reason: WaiterCancelReason | null; note: string | null } | { ok: false; error: string } {
  const rawReason = body.reason ?? null;
  if (rawReason !== null && !(WAITER_CANCEL_REASONS as readonly unknown[]).includes(rawReason)) {
    return { ok: false, error: "That is not a reason to cancel" };
  }
  const reason = rawReason as WaiterCancelReason | null;
  const rawNote = body.note ?? null;
  if (rawNote !== null && typeof rawNote !== "string") return { ok: false, error: "The note must be text" };
  const note = rawNote === null ? null : rawNote.replace(/\s+/g, " ").trim() || null;
  if (note === null) return { ok: true, reason, note: null };
  // deno-lint-ignore no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(note)) return { ok: false, error: "The note must be plain text" };
  if ([...note].length > CANCEL_NOTE_MAX) return { ok: false, error: `Keep the note under ${CANCEL_NOTE_MAX} characters` };
  if (reason === null) return { ok: false, error: "Pick a reason for the note" };
  return { ok: true, reason, note };
}

/** One waiter action on `bill`; `body.action` is already one of the four. */
export async function closeBillAction(
  admin: SupabaseClient,
  bill: BillRow,
  staff: { placeId: string; keyHash: string },
  body: Record<string, unknown>,
): Promise<Response> {
  const log = (outcome: unknown) =>
    console.log("[service-bill-close]", JSON.stringify({ bill_id: bill.id, place_id: staff.placeId, action: body.action, outcome }));

  // Received on a bill the guest accepted: the waiter's half pays it
  // (pay_bill_receive at the bill's own version). No card pays a bill
  // (MESITA-4708): no Stripe here.
  if (body.action === "received") {
    if (bill.status === "paid") {
      log("already");
      return json({ ok: true, outcome: "already" });
    }
    if (bill.status !== "accepted") {
      log("not_accepted");
      return json({ ok: false, code: "not_accepted", error: "The guest has not accepted this bill yet" }, 409);
    }
    const r = await callTabRpc(admin, "pay_bill_receive", {
      p_bill_id: bill.id,
      p_place_id: staff.placeId,
      p_version: bill.version,
      p_key_hash: staff.keyHash,
    });
    log(r.ok === true ? r.outcome : r.code);
    if (r.ok !== true) {
      if (r.code === "ended") return json({ ok: false, code: "expired", error: "This bill expired. Send it again." }, 409);
      const refusal = billRefusal(r);
      return json(refusal.body, refusal.status);
    }
    // MESITA-5806: the bill is paid; the place's open Monitor shows the visit.
    await tellPlace(admin, "bill", bill.id, staff.placeId);
    // MESITA-5809: SQL wrote the guest's bill_paid row; its push goes after the answer.
    if (billPaidBy(r)) runInBackground(sendBillPaidPush(admin, bill.id));
    return json({ ok: true, outcome: "received" });
  }

  if (body.action === "receive" || body.action === "unreceive") {
    const r = body.action === "receive"
      ? await callTabRpc(admin, "pay_bill_receive", {
        p_bill_id: bill.id,
        p_place_id: staff.placeId,
        p_version: body.version,
        p_key_hash: staff.keyHash,
      })
      : await callTabRpc(admin, "pay_bill_unreceive", { p_bill_id: bill.id, p_place_id: staff.placeId });
    log(r.ok === true ? r.outcome : r.code);
    if (r.ok !== true) {
      const refusal = billRefusal(r);
      return json(refusal.body, refusal.status);
    }
    // MESITA-5806: a receive that pays the bill shows on the place's open Monitor.
    await tellPlace(admin, "bill", bill.id, staff.placeId);
    // MESITA-5809: a receive that paid it tells the guest, after the answer.
    if (billPaidBy(r)) runInBackground(sendBillPaidPush(admin, bill.id));
    return json({ ok: true, outcome: r.outcome });
  }

  // Cancel: the waiter's ✕, with the reason they picked and a note
  // (MESITA-5777), stored in the statement that ends the bill. A bad reason
  // or note ends nothing. No card pays a bill (MESITA-4708): no Stripe here.
  const why = cancelWhy(body);
  if (!why.ok) {
    log("bad_request");
    return json({ ok: false, code: "bad_request", error: why.error }, 400);
  }
  const out = await endTicket(admin, bill, "waiter", { placeId: staff.placeId }, { reason: why.reason, note: why.note });
  const r: Record<string, unknown> = out.ok ? { ok: true } : { ok: false, code: out.code, tab_id: out.tabId ?? null };
  log(r.ok === true ? "cancelled" : r.code);
  if (r.ok !== true) {
    // pay_bill_end refused the reason or the note: nothing ended.
    if (r.code === "bad_request") return json({ ok: false, code: "bad_request", error: "That is not a reason to cancel" }, 400);
    const refusal = billRefusal(r);
    return json(refusal.body, refusal.status);
  }
  return json({ ok: true, outcome: "cancelled" });
}
