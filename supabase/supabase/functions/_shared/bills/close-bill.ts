// The waiter's side of a bill: receive, not_yet, cancel
// (service-bill-close, MESITA-5448). The caller has checked the staff token
// and that the bill is this place's.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { callTabRpc } from "./tab.ts";
import type { BillRow } from "./pay-bill.ts";
import { endTicket } from "./pay-bill-end.ts";
import { billRefusal } from "./pay-bill-refusals.ts";
import { tellPlace } from "../business/place-live.ts";
import { runInBackground } from "../core/background.ts";
import { billPaidBy, sendBillPaidPush } from "./bill-paid-push.ts";
import { countBillVisit } from "../rewards/bill-visit.ts";
import { WAITER_CANCEL_NOTE_MAX, WAITER_CANCEL_REASONS, type WaiterCancelReason } from "../tickets/catalog.ts";

/** The reasons a waiter picks when they cancel a checkout (MESITA-5777): the
 *  catalog's, the same list the waiter's page offers (MESITA-5808). */
export { WAITER_CANCEL_NOTE_MAX, WAITER_CANCEL_REASONS, type WaiterCancelReason };

/** A cancel's `reason` and `note`, read from the body (MESITA-5777). The
 *  reason is required (MESITA-5828): one of the catalog's six, so every
 *  waiter's cancel is on record with why; the waiter's page always sends one
 *  (MESITA-5808). The note is optional plain text: trimmed, every run of
 *  whitespace (line breaks too) one space, any other control character
 *  refused; blank is none. Pure. */
export function cancelWhy(
  body: Record<string, unknown>,
): { ok: true; reason: WaiterCancelReason; note: string | null } | { ok: false; error: string } {
  const rawReason = body.reason ?? null;
  if (rawReason === null) return { ok: false, error: "Pick a reason to cancel" };
  if (!(WAITER_CANCEL_REASONS as readonly unknown[]).includes(rawReason)) {
    return { ok: false, error: "That is not a reason to cancel" };
  }
  const reason = rawReason as WaiterCancelReason;
  const rawNote = body.note ?? null;
  if (rawNote !== null && typeof rawNote !== "string") return { ok: false, error: "The note must be text" };
  const note = rawNote === null ? null : rawNote.replace(/\s+/g, " ").trim() || null;
  if (note === null) return { ok: true, reason, note: null };
  // deno-lint-ignore no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(note)) return { ok: false, error: "The note must be plain text" };
  // Characters are code points, as pay_bills.cancel_note's char_length and
  // the waiter's field count them (MESITA-5938).
  if ([...note].length > WAITER_CANCEL_NOTE_MAX) return { ok: false, error: `Keep the note under ${WAITER_CANCEL_NOTE_MAX} characters` };
  return { ok: true, reason, note };
}

/** One waiter action on `bill`; `body.action` is already one of the three. */
export async function closeBillAction(
  admin: SupabaseClient,
  bill: BillRow,
  staff: { placeId: string; keyHash: string },
  body: Record<string, unknown>,
): Promise<Response> {
  const log = (outcome: unknown) =>
    console.log("[service-bill-close]", JSON.stringify({ bill_id: bill.id, place_id: staff.placeId, action: body.action, outcome }));

  if (body.action === "receive" || body.action === "not_yet") {
    const r = body.action === "receive"
      ? await callTabRpc(admin, "pay_bill_receive", {
        p_bill_id: bill.id,
        p_place_id: staff.placeId,
        p_version: body.version,
        p_key_hash: staff.keyHash,
      })
      : await callTabRpc(admin, "pay_bill_not_received", { p_bill_id: bill.id, p_place_id: staff.placeId, p_version: body.version });
    log(r.ok === true ? r.outcome : r.code);
    if (r.ok !== true) {
      const refusal = billRefusal(r);
      return json(refusal.body, refusal.status);
    }
    // MESITA-5806: a receive that pays the bill shows on the place's open Monitor.
    await tellPlace(admin, "bill", bill.id, staff.placeId);
    // MESITA-5809: a receive that paid it tells the guest, after the answer.
    if (billPaidBy(r)) runInBackground(sendBillPaidPush(admin, bill.id));
    // MESITA-8039, One QR: the paid bill is also today's visit on the guest's card.
    if (billPaidBy(r)) runInBackground(countBillVisit(admin, bill.id));
    return json({ ok: true, outcome: r.outcome });
  }

  // Cancel: the waiter's ✕, with the reason they picked (required since
  // MESITA-5828) and a note (MESITA-5777), stored in the statement that ends
  // the bill. A missing or bad reason, or a bad note, ends nothing. No
  // Stripe here: while a card pays the bill (MESITA-6653, bill-card.ts),
  // pay_bill_end answers confirming and nothing ends.
  const why = cancelWhy(body);
  if (!why.ok) {
    log("bad_request");
    return json({ ok: false, code: "bad_request", error: why.error }, 400);
  }
  const out = await endTicket(admin, bill, "waiter", { placeId: staff.placeId }, { reason: why.reason, note: why.note });
  const r: Record<string, unknown> = out.ok ? { ok: true } : { ok: false, code: out.code, tab_id: out.tabId ?? null };
  log(r.ok === true ? "cancelled" : r.code);
  if (r.ok !== true) {
    // pay_bill_end refused the call (a reason, a note or the caller it does
    // not take; cancelWhy already passed both): nothing ended.
    if (r.code === "bad_request") return json({ ok: false, code: "bad_request", error: "Mesita refused this cancel. Nothing changed." }, 400);
    const refusal = billRefusal(r);
    return json(refusal.body, refusal.status);
  }
  return json({ ok: true, outcome: "cancelled" });
}
