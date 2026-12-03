// The guest's side of the waiter-led bill: the answer to a bill
// (consumer-web-answer-bill) and the QR and poll (consumer-web-get-pay-code),
// MESITA-5448. The callers checked the body; these throw on a failed read.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { callTabRpc, hashTabToken, mintTabToken } from "./tab.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { readWalletPlaces } from "../wallet/wallet.ts";
import { BILL_PAY_MIN, billRefusal, billState, endTicket, guestBillView, hashPayCode, mintPayCode, readBill, readBillAttempt, readGuestActiveBill, readTyping, seeBill } from "./pay-bill.ts";

/** The guest's `action` on `billId`; `version` is the one on screen. */
export async function answerBill(
  admin: SupabaseClient,
  user: { id: string },
  input: { billId: string; action: unknown; version: unknown },
): Promise<Response> {
  const { billId, action, version } = input;
  const versioned = action === "accept" || action === "decline";
  let r: Record<string, unknown>;
  if (action === "cancel") {
    const bill = await readBill(admin, billId);
    if (!bill || bill.consumer_id !== user.id) r = { ok: false, code: "gone" };
    else {
      const k = paymentsStripeKey();
      const out = await endTicket(admin, k ? stripeClient(k) : null, bill, "guest", { consumerId: user.id });
      r = out.ok ? { ok: true, outcome: "cancelled" } : { ok: false, code: out.code, tab_id: out.tabId ?? null };
    }
  } else if (action === "accept") {
    r = await callTabRpc(admin, "pay_bill_accept", {
      p_bill_id: billId,
      p_consumer_id: user.id,
      p_version: version,
      // The attempt's own key: nobody scans it, so its plaintext is dropped.
      p_token_hash: await hashTabToken(mintTabToken()),
      p_window_minutes: BILL_PAY_MIN,
    });
  } else {
    r = await callTabRpc(admin, "pay_bill_decline", {
      p_bill_id: billId,
      p_consumer_id: user.id,
      p_version: versioned ? version : 0,
      p_not_mine: action === "not_mine",
    });
  }
  console.log("[consumer-web-answer-bill]", JSON.stringify({ action, bill_id: billId, outcome: r.ok === true ? r.outcome : r.code }));
  if (r.ok !== true) {
    const refusal = billRefusal(r);
    return json(refusal.body, refusal.status);
  }
  return json({ ok: true, outcome: r.outcome, attempt_id: r.attempt_id ?? null, tab_id: r.tab_id ?? null, status: r.status ?? null });
}

/** The guest's QR (`mint`) and poll: the bill on screen or the newest live one. */
export async function readGuestPayCode(
  admin: SupabaseClient,
  user: { id: string },
  input: { mint: unknown; billId: unknown; placeId: unknown },
): Promise<Response> {
  const { mint, billId, placeId } = input;
  const nowMs = Date.now();
  let code: { url: string; expires_at: string } | null = null;
  if (mint === true) {
    const c = mintPayCode();
    const r = await callTabRpc(admin, "pay_guest_code_set", { p_consumer_id: user.id, p_token_hash: await hashPayCode(c.token), p_place_id: isUuid(placeId) ? placeId : null });
    if (r.ok !== true) throw new Error("pay_guest_code_set: refused");
    code = { url: c.url, expires_at: String(r.expires_at) };
  }

  let found: Awaited<ReturnType<typeof readGuestActiveBill>> = null;
  if (isUuid(billId)) {
    const bill = await readBill(admin, billId);
    if (bill && bill.consumer_id === user.id) found = { bill, attempt: await readBillAttempt(admin, bill) };
  }
  // A bill that ended unpaid gives way to the one the waiter sent after it
  // ("Send again" opens a new row, MESITA-4905). Never to one still open.
  if (found && ["cancelled", "expired"].includes(billState(found.bill, found.attempt, nowMs))) {
    const next = await readGuestActiveBill(admin, user.id, paymentsLivemode(), nowMs);
    if (next && billState(next.bill, next.attempt, nowMs) !== "open") found = next;
  }
  found ??= await readGuestActiveBill(admin, user.id, paymentsLivemode(), nowMs);
  // MESITA-5230: this poll is the guest being here; a waiter gone a minute
  // ends it, and so does the clock (MESITA-5236).
  if (found && !found.bill.ended_by && !found.bill.left_by && ["open", "sent", "declined", "accepted"].includes(found.bill.status)) {
    const bill = await seeBill(admin, found.bill, "guest");
    if (bill !== found.bill) found = { bill, attempt: await readBillAttempt(admin, bill) };
  }
  let bill = null;
  if (found) {
    const placesRes = await readWalletPlaces(admin, [found.bill.place_id]);
    if (!placesRes.ok) throw new Error(placesRes.error);
    const place = placesRes.places.get(found.bill.place_id);
    bill = {
      ...guestBillView(found.bill, found.attempt, nowMs),
      place: { id: found.bill.place_id, name: place?.name ?? null, photo_url: place?.photo ?? null },
    };
  }
  const waiting = !bill || bill.state === "open" || bill.state === "cancelled" || bill.state === "expired" || bill.state === "paid";
  const typing = waiting ? await readTyping(admin, user.id, nowMs) : null;
  return json({ ok: true, code, bill, typing, server_time: new Date(nowMs).toISOString() });
}
