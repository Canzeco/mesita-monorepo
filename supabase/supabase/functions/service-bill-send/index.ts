// Supabase Edge Function — service-bill-send
//
// MESITA-4823 (waiter-led pay): the waiter sends the bill and the tip, or
// edits them until the guest accepts. `version` is the one the screen read.
//
// Body: { bill_id, place_id, staff_token, version, bill_cents, tip_cents }
// Response: { ok: true, outcome: sent | replayed, version }
//   400 bad_request | amount_required · 403 scan_needed | forbidden ·
//   404 gone · 409 stale (+version) | accepted | expired | guest_busy | too_many |
//   code_needed (+code_step needed | no_codes; MESITA-5773, only while the
//   flag waiter_codes is on: no amount reaches the guest before the waiter's
//   code is on the bill) · 503 code_unchecked (MESITA-5933: the flag could
//   not be read, so nothing is sent; the gate fails closed)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { callTabRpc } from "../_shared/bills/tab.ts";
import { BILL_ANSWER_MIN, billCodeRefusal, billRefusal, billStaff, readCents } from "../_shared/bills/pay-bill.ts";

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
    const staff = await billStaff(env.serviceKey, body, Date.now());
    if (!staff) return json({ ok: false, code: "scan_needed", error: "Scan the guest's QR again" }, 403);
    const noCode = await billCodeRefusal(admin, body.bill_id, staff.placeId);
    if (noCode) return json(noCode.body, noCode.status);
    const r = await callTabRpc(admin, "pay_bill_send", {
      p_bill_id: body.bill_id,
      p_place_id: staff.placeId,
      p_version: body.version,
      p_bill_cents: bill,
      p_tip_cents: tip,
      p_key_hash: staff.keyHash,
      p_window_minutes: BILL_ANSWER_MIN,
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
