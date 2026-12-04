// Supabase Edge Function — consumer-bill-cancel
//
// The guest's Cancel on a bill not yet paid (GuestTabView). `tab_id` is the
// bill the guest accepted (MESITA-5452: one row): "cancel" and "close" end it
// cancelled through the one door (pay_bill_end, its held credit freed); once
// the waiter's Receive is going through it answers 409 charging, and a paid
// bill 409 verified. MESITA-5239: the guest-led tab's modes are gone.
//
// Body: { tab_id: uuid, mode: "cancel" | "change" | "close" }
// Response: { ok: true, outcome: cancelled, bill_version: null }
//   400 (a malformed call) · 401 sign_in · 404 not_found ·
//   409 charging | verified

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { endTicket, readBill } from "../_shared/bills/pay-bill.ts";

serveJson("consumer-bill-cancel", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to pay" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { tab_id: tabId, mode } = bodyRes.body;
  if (!isUuid(tabId)) return json({ ok: false, error: "tab_id must be a tab id" }, 400);
  if (mode !== "cancel" && mode !== "change" && mode !== "close") {
    return json({ ok: false, error: "mode is cancel, change or close" }, 400);
  }

  try {
    const bill = await readBill(admin, tabId);
    if (!bill || bill.consumer_id !== user.id || !bill.tender) {
      return json({ ok: false, code: "not_found", error: "This bill is gone" }, 404);
    }
    const verified = () => json({ ok: false, code: "verified", error: "This bill is already paid." }, 409);
    if (bill.status === "paid") return verified();
    if (bill.status !== "accepted") return json({ ok: true, outcome: "cancelled", bill_version: null });
    const ended = await endTicket(admin, bill, "guest", { consumerId: user.id });
    if (ended.ok) return json({ ok: true, outcome: "cancelled", bill_version: null });
    if (ended.code === "confirming") return json({ ok: false, code: "charging", error: "The waiter already confirmed. Your card is being charged." }, 409);
    if (ended.code === "paid") return verified();
    return json({ ok: false, code: "not_found", error: "This bill is gone" }, 404);
  } catch (err) {
    return failWithRequestId("consumer-bill-cancel", "Couldn't cancel. Try again.", err);
  }
});
