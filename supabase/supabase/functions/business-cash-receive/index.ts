// Supabase Edge Function — business-cash-receive
//
// MESITA-4502: a signed-in business user marks a guest's cash amount
// received. No waiter code. The closed ticket is written here. A second
// tap returns the first result. A mismatched amount writes nothing.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canEdit, requirePlaceAccess, viewerRefused } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { callTabRpc, receivedBillId, rpcRefusal } from "../_shared/bills/tab.ts";
import { tellPlace } from "../_shared/business/place-live.ts";
import { runInBackground } from "../_shared/core/background.ts";
import { billPaidBy, sendBillPaidPush } from "../_shared/bills/bill-paid-push.ts";
import { countBillVisit } from "../_shared/rewards/bill-visit.ts";

serveJson("business-cash-receive", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  // bill_id names the bill; attempt_id is the older name for the same id.
  const attemptId = bodyRes.body.bill_id ?? bodyRes.body.attempt_id;
  const amount = bodyRes.body.amount_cents;
  if (!isUuid(placeId) || !isUuid(attemptId) || typeof amount !== "number" || !Number.isInteger(amount)) {
    return json({ ok: false, code: "bad_request", error: "place_id, bill_id, and amount_cents are required" }, 400);
  }
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canEdit(access.role)) return viewerRefused();

  // MESITA-5452: the app's attempt_id is the accepted bill's id.
  const r = await callTabRpc(admin, "pay_bill_cash_receive", {
    p_bill_id: attemptId,
    p_place_id: placeId,
    p_amount_cents: amount,
  });
  if (r.ok !== true) {
    const refusal = rpcRefusal(r);
    const status = refusal.code === "forbidden"
      ? 403
      : refusal.code === "gone" || refusal.code === "not_found"
      ? 404
      : 409;
    return json({ ok: false, code: refusal.code, error: refusal.code === "amount_changed" ? "Amount changed. Refresh this list." : refusal.error }, status);
  }
  // MESITA-5806: the place's open Monitor shows the paid visit. MESITA-5892:
  // the id told is the bill row's own, as pay_bill_cash_receive answers it,
  // not the app's attempt_id.
  const billId = receivedBillId(r);
  if (billId) await tellPlace(admin, "bill", billId, placeId);
  // MESITA-5809: SQL wrote the guest's bill_paid row; its push goes after the answer.
  if (billId && billPaidBy(r)) runInBackground(sendBillPaidPush(admin, billId));
  // MESITA-8039, One QR: the paid bill is also today's visit on the guest's card.
  if (billId && billPaidBy(r)) runInBackground(countBillVisit(admin, billId));
  return json({ ok: true, outcome: r.outcome, tab_id: r.tab_id ?? null });
});
