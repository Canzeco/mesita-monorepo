// Supabase Edge Function — service-bill-close
//
// THE HANDSHAKE (MESITA-4889): the waiter's side of a bill. Any phone signed
// in at the place; a second tap moves nothing.
//   receive    pay_bill_receive, on the version on screen: closes the bill when
//              the guest already paid, waits for them when not
//   unreceive  takes that tap back, until the guest pays
//   cancel     the waiter's ✕ (MESITA-5236): ends the ticket for both sides
//              in any live state, before Send too, through endTicket, with
//              the reason the waiter picked and a short note (MESITA-5777)
//   received   an open page from before the handshake: accepted bills only
//
// Body: { bill_id, place_id, staff_token, action: receive | unreceive | cancel |
//         received, version? (receive), reason? note? (cancel) }
//   reason: not_same_person | wrong_amount | guest_left | technical_problem |
//           guest_asked | other; none stores waiter_cancelled
//   note:   plain text, trimmed, at most 140 characters; only with a reason
// Response: { ok: true, outcome: paid | ready | undone | cancelled | received |
//             already | confirming }
//   400 bad_request · 403 scan_needed | forbidden · 404 gone ·
//   409 stale (+version) | accepted | not_accepted | expired | ended | paid |
//   confirming | already_final · 503 try_again

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { billStaff, readBill } from "../_shared/bills/pay-bill.ts";
import { cancelWhy, closeBillAction } from "../_shared/bills/close-bill.ts";

serveJson("service-bill-close", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  if (
    !isUuid(body.bill_id) || !["receive", "unreceive", "received", "cancel"].includes(String(body.action)) ||
    (body.action === "receive" && !Number.isInteger(body.version))
  ) {
    return json({ ok: false, code: "bad_request", error: "That is not a bill" }, 400);
  }
  if (body.action === "cancel") {
    const why = cancelWhy(body);
    if (!why.ok) return json({ ok: false, code: "bad_request", error: why.error }, 400);
  }

  try {
    const staff = await billStaff(env.serviceKey, body, Date.now());
    if (!staff) return json({ ok: false, code: "scan_needed", error: "Scan the guest's QR again" }, 403);
    const bill = await readBill(admin, body.bill_id);
    if (!bill) return json({ ok: false, code: "gone", error: "This bill is gone" }, 404);
    if (bill.place_id !== staff.placeId) return json({ ok: false, code: "forbidden", error: "This bill is for another place" }, 403);
    return await closeBillAction(admin, bill, staff, body);
  } catch (err) {
    return failWithRequestId("service-bill-close", "Couldn't reach Mesita. Tap again.", err);
  }
});
