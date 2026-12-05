// The waiter's side of the handshake: receive, unreceive, cancel, received
// (service-bill-close, MESITA-5448). The caller has checked the staff token
// and that the bill is this place's.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { callTabRpc } from "./tab.ts";
import { billRefusal, type BillRow, endTicket } from "./pay-bill.ts";
import { tellPlace } from "../business/place-live.ts";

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
    return json({ ok: true, outcome: r.outcome });
  }

  // No card pays a bill (MESITA-4708): no Stripe here.
  const out = await endTicket(admin, bill, "waiter", { placeId: staff.placeId });
  const r: Record<string, unknown> = out.ok ? { ok: true } : { ok: false, code: out.code, tab_id: out.tabId ?? null };
  log(r.ok === true ? "cancelled" : r.code);
  if (r.ok !== true) {
    const refusal = billRefusal(r);
    return json(refusal.body, refusal.status);
  }
  return json({ ok: true, outcome: "cancelled" });
}
