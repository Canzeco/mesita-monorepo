// Supabase Edge Function — service-bill-send
//
// MESITA-4823 (waiter-led pay): the waiter sends the bill and the tip, or
// edits them until the guest accepts. `version` is the one the screen read.
//
// Body: { bill_id, place_id, staff_token, version, bill_cents, tip_cents }
// Response: { ok: true, outcome: sent | replayed, version }
//   400 bad_request | amount_required · 403 scan_needed | forbidden |
//   own_bill (MESITA-6774: the caller's session is the bill's own guest) ·
//   404 gone · 409 stale (+version) | accepted | expired | guest_busy | too_many
//   No waiter code (MESITA-6304): the scan token is the waiter's key and the
//   guest's own Pay is the check.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { COMMERCE_ENDED, commerceEnded } from "../_shared/business/commerce-accounts.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { callTabRpc } from "../_shared/bills/tab.ts";
import { readCents } from "../_shared/bills/pay-bill-input.ts";
import { billStaff, ownBillRefusal } from "../_shared/bills/pay-bill-staff.ts";
import { billRefusal } from "../_shared/bills/pay-bill-refusals.ts";

serveJson("service-bill-send", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  if (!isUuid(body.bill_id) || !Number.isInteger(body.version)) {
    return json({ ok: false, code: "bad_request", error: "That is not a bill" }, 400);
  }
  const bill = readCents(body.bill_cents, 1);
  if (bill === null) return json({ ok: false, code: "amount_required", error: "Type the bill" }, 400);
  const tip = readCents(body.tip_cents, 0);
  if (tip === null) return json({ ok: false, code: "amount_required", error: "Type a tip like 30 or 30.50" }, 400);

  try {
    const staff = await billStaff(admin, env.serviceKey, body, Date.now());
    if (!staff) return json({ ok: false, code: "scan_needed", error: "Scan the guest's QR again" }, 403);
    // MESITA-6774: a guest never sends their own bill.
    const own = await ownBillRefusal(req, env, admin, { billId: body.bill_id });
    if (own) return own;
    if (await commerceEnded(admin, staff.placeId)) return json(COMMERCE_ENDED, 409);
    const r = await callTabRpc(admin, "pay_bill_send", {
      p_bill_id: body.bill_id,
      p_place_id: staff.placeId,
      p_version: body.version,
      p_bill_cents: bill,
      p_tip_cents: tip,
      p_key_hash: staff.keyHash,
    });
    console.log("[service-bill-send]", JSON.stringify({ bill_id: body.bill_id, place_id: staff.placeId, outcome: r.ok === true ? r.outcome : r.code }));
    if (r.ok !== true) {
      const refusal = billRefusal(r);
      return json(refusal.body, refusal.status);
    }
    return json({ ok: true, outcome: r.outcome, version: r.version, deadline_at: r.deadline_at ?? null, server_time: new Date().toISOString() });
  } catch (err) {
    return failWithRequestId("service-bill-send", "Couldn't send the bill. Try again.", err);
  }
});
