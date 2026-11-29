// Supabase Edge Function — visit-web-close-bill
//
// THE HANDSHAKE (MESITA-4889): the waiter's side of a bill. Any phone signed
// in at the place; a second tap moves nothing.
//   receive    pay_bill_receive, on the version on screen: closes the bill when
//              the guest already paid, waits for them when not
//   unreceive  takes that tap back, until the guest pays
//   cancel     the waiter's ✕ (MESITA-5236): ends the ticket for both sides
//              in any live state, before Send too, through endTicket
//   received   an open page from before the handshake: accepted bills only
//
// Body: { bill_id, place_id, staff_token, action: receive | unreceive | cancel |
//         received, version? (receive) }
// Response: { ok: true, outcome: paid | ready | undone | cancelled | received |
//             already | confirming }
//   400 bad_request · 403 staff_code_needed | forbidden · 404 gone ·
//   409 stale (+version) | accepted | not_accepted | expired | ended | paid |
//   confirming | already_final · 503 try_again

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/http.ts";
import { openRequest } from "../_shared/request.ts";
import { isUuid } from "../_shared/place-id.ts";
import { callTabRpc } from "../_shared/tab.ts";
import { confirmAttempt } from "../_shared/guest-attempt.ts";
import { billRefusal, billStaff, endTicket, readBill, readBillAttempt } from "../_shared/pay-bill.ts";

serveJson("visit-web-close-bill", async (req) => {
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

  try {
    const staff = await billStaff(admin, env.serviceKey, body, Date.now());
    if (!staff) return json({ ok: false, code: "staff_code_needed", error: "Type the waiter code" }, 403);
    const bill = await readBill(admin, body.bill_id);
    if (!bill) return json({ ok: false, code: "gone", error: "This bill is gone" }, 404);
    if (bill.place_id !== staff.placeId) return json({ ok: false, code: "forbidden", error: "This bill is for another place" }, 403);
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
          p_waiter_id: staff.waiterId,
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
  } catch (err) {
    return failWithRequestId("visit-web-close-bill", "Couldn't reach Mesita. Tap again.", err);
  }
});
