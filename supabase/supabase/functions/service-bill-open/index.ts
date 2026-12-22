// Supabase Edge Function — service-bill-open
//
// MESITA-4823 (waiter-led pay): the waiter scanned the guest's QR or
// starts over a bill that ended. Answers the bill
// session the waiter types into; the QR may rotate after that.
//
// Body: { place_id, staff_token, token | again_bill_id }
// Response: { ok: true, bill_id, outcome: opened | reused, server_time }
//   400 bad_request · 403 scan_needed | own_bill (MESITA-6774: the caller's
//   session is the QR's own guest) · 404 code_gone | gone (the place is not
//   active: it can't take payments) ·
//   409 too_many | not_over | pay_off (Pay Bill is off here: Mesita's
//   switch, MESITA-5557, the owner's, MESITA-5605, or a place with no active
//   Commerce account, MESITA-7240)
//   429 checkout_limit, retry_at (MESITA-5762): the guest started as many new
//   checkouts this hour as pay_bill_checkouts_per_guest_hour allows. Taken
//   inside pay_bill_open, so a rescan of a live bill takes no slot; no bill
//   is written and the hit is logged in app_limit_hits.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityRefusal } from "../_shared/core/capabilities.ts";
import { openRequest } from "../_shared/core/request.ts";
import { MONEY_CURRENCY } from "../_shared/wallet/money.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { readVoucherPlace } from "../_shared/wallet/wallet.ts";
import { callTabRpc } from "../_shared/bills/tab.ts";
import { hashPayCode, readOpenBy } from "../_shared/bills/pay-bill-input.ts";
import { billStaff, ownBillRefusal } from "../_shared/bills/pay-bill-staff.ts";
import { billRefusal, readPayBillClosed } from "../_shared/bills/pay-bill-refusals.ts";
import { tellPlace } from "../_shared/business/place-live.ts";

serveJson("service-bill-open", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const by = readOpenBy(body);
  if (!by) return json({ ok: false, code: "bad_request", error: "That is not a guest's Mesita QR" }, 400);
  // MESITA-7700: with Payments off no bill opens, scanned or opened again,
  // and the staff page says so.
  const off = await capabilityRefusal(admin, "payments");
  if (off) return off;

  try {
    const staff = await billStaff(admin, env.serviceKey, body, Date.now());
    if (!staff) return json({ ok: false, code: "scan_needed", error: "Scan the guest's QR again" }, 403);
    const codeHash = by.kind === "token" ? await hashPayCode(by.token) : null;
    // MESITA-6774: a guest never opens a bill on their own QR.
    const own = await ownBillRefusal(req, env, admin, by.kind === "token" ? { codeHash: codeHash! } : { billId: by.billId });
    if (own) return own;
    const placeRes = await readVoucherPlace(admin, staff.placeId);
    if (!placeRes.ok) throw new Error(placeRes.error);
    const place = placeRes.place;
    if (!place || place.state !== "active") {
      return json({ ok: false, code: "gone", error: "This place can't take payments" }, 404);
    }
    const livemode = paymentsLivemode();
    const offBy = await readPayBillClosed(admin, staff.placeId, livemode);
    if (offBy) {
      console.log("[service-bill-open]", JSON.stringify({ place_id: staff.placeId, by: by.kind, outcome: "pay_off", off_by: offBy }));
      const refusal = billRefusal({ code: "pay_off" });
      return json(refusal.body, refusal.status);
    }
    const r = await callTabRpc(admin, "pay_bill_open", {
      p_code_hash: codeHash,
      p_again_bill_id: by.kind === "again" ? by.billId : null,
      p_place_id: staff.placeId,
      p_currency: String(place.currency ?? MONEY_CURRENCY).toLowerCase(),
      p_livemode: livemode,
      p_key_hash: staff.keyHash,
    });
    console.log("[service-bill-open]", JSON.stringify({ place_id: staff.placeId, by: by.kind, outcome: r.ok === true ? r.outcome : r.code }));
    if (r.ok !== true) {
      const refusal = billRefusal(r);
      return json(refusal.body, refusal.status);
    }
    // MESITA-5806: the place's open Monitor re-reads its lists.
    if (typeof r.bill_id === "string") await tellPlace(admin, "bill", r.bill_id, staff.placeId);
    return json({ ok: true, bill_id: r.bill_id, outcome: r.outcome, server_time: new Date().toISOString() });
  } catch (err) {
    return failWithRequestId("service-bill-open", "Couldn't open the bill. Try again.", err);
  }
});
