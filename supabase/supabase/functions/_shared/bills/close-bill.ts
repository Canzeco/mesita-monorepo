// The waiter's side of the handshake: receive, unreceive, cancel, received
// (visit-web-close-bill, MESITA-5448). The caller has checked the staff token
// and that the bill is this place's.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { callTabRpc } from "./tab.ts";
import { confirmAttempt } from "./guest-attempt.ts";
import { billRefusal, type BillRow, endTicket, readBillAttempt } from "./pay-bill.ts";

/** One waiter action on `bill`; `body.action` is already one of the four. */
export async function closeBillAction(
  admin: SupabaseClient,
  bill: BillRow,
  staff: { placeId: string; keyHash: string },
  body: Record<string, unknown>,
): Promise<Response> {
  const log = (outcome: unknown) =>
    console.log("[visit-web-close-bill]", JSON.stringify({ bill_id: bill.id, place_id: staff.placeId, action: body.action, outcome }));

  if (body.action === "received") {
    const attempt = await readBillAttempt(admin, bill);
    if (!attempt) return json({ ok: false, code: "not_accepted", error: "The guest has not accepted this bill yet" }, 409);
    // No card pays a bill (MESITA-4708): no Stripe here.
    const out = await confirmAttempt(admin, null, attempt, { placeId: staff.placeId, keyHash: staff.keyHash });
    log(out.ok ? out.outcome : out.code);
    if (!out.ok) {
      return json({ ok: false, code: out.code, error: out.code === "expired" ? "This bill expired. Send it again." : out.error }, out.status);
    }
    return json({ ok: true, outcome: out.outcome === "verified" ? "received" : out.outcome === "already_verified" ? "already" : "confirming" });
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
    return json({ ok: true, outcome: r.outcome });
  }

  // No card pays a bill (MESITA-4708): no Stripe here.
  const out = await endTicket(admin, null, bill, "waiter", { placeId: staff.placeId });
  const r: Record<string, unknown> = out.ok ? { ok: true } : { ok: false, code: out.code, tab_id: out.tabId ?? null };
  log(r.ok === true ? "cancelled" : r.code);
  if (r.ok !== true) {
    const refusal = billRefusal(r);
    return json(refusal.body, refusal.status);
  }
  return json({ ok: true, outcome: "cancelled" });
}
