// Supabase Edge Function — consumer-voucher-purchase-get
//
// MESITA-5145, the Pay Bill offer: the bill's screen polls its Prepay every
// 5 seconds while Pay waits ("Your Prepay is processing"). Status by
// purchase_id, only the signed-in guest's own purchase (another guest's id
// reads as not_found). It never re-runs a buy gate (replaying the buy body
// would). A purchase still open reads its PaymentIntent on the place's
// account: succeeded credits it (what was paid at once, the bonus 3 hours
// later), canceled releases it (_shared/wallet/voucher-purchase.ts). Paid re-prices
// the guest's live bill at the place (MESITA-5422, requoteLiveBill).
//
// Body: { purchase_id: uuid }
// Response: { ok: true, purchase_id, status: processing | requires_action |
//   paid | failed | expired (MESITA-5611: a purchase under review that was
//   never paid reads processing, as its ticket_status does), ticket_status (MESITA-5545, the ticket catalog's
//   voucher status: processing | paid_bonus_pending | completed | failed |
//   disputed | refunded), voucher, origin, bonus_available_at (paid only;
//   null otherwise) }
// Refusals: 400 bad_body (field=purchase_id) · 401 sign_in · 404 not_found ·
//   503 payments not configured · 502 stripe_unreachable

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { purchaseStore } from "../_shared/wallet/purchase-pi.ts";
import { purchaseStatus, purchaseTicketStatus, type StoredPurchase } from "../_shared/wallet/voucher-purchase.ts";
import { paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { requoteLiveBill } from "../_shared/bills/pay-bill.ts";

serveJson("consumer-voucher-purchase-get", async (req) => {
  const ctx = await requireConsumerRequest(req, { suspendedOk: true });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const purchaseId = bodyRes.body.purchase_id;
  if (!isUuid(purchaseId)) return json({ ok: false, code: "bad_body", field: "purchase_id", error: "purchase_id must be a uuid" }, 400);

  const store = purchaseStore(admin);
  const row = await store.read(purchaseId);
  if (!row || row.consumer_id !== user.id) return json({ ok: false, code: "not_found", error: "No such purchase" }, 404);

  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, error: "Payments are not available right now" }, 503);
  let status;
  try {
    status = await purchaseStatus(store, stripeClient(key), row, Date.now());
  } catch (err) {
    console.error("[consumer-voucher-purchase-get] status", JSON.stringify({ purchase_id: row.id, error: errorMessage(err) }));
    return json({ ok: false, code: "stripe_unreachable", error: "We couldn't reach the bank. Try again." }, 502);
  }

  let bonusAt: string | null = null;
  // Read after the poll settled the row: what the catalog status is read from.
  const { data: extra, error: extraErr } = await admin.from("wallet_purchases").select("origin, status, dispute_status, paid_at")
    .eq("id", row.id).maybeSingle();
  // MESITA-5611: a failed read is logged; the poll's answer stands in below.
  if (extraErr) console.error("[consumer-voucher-purchase-get] stored_read", JSON.stringify({ purchase_id: row.id, error: extraErr.message }));
  const stored = extra as ({ origin: string | null } & StoredPurchase) | null;
  if (status === "paid") {
    // MESITA-5422: the credit re-prices a bill waiting on this guest here.
    await requoteLiveBill(admin, user.id, row.place_id);
    const { data, error: bonusErr } = await admin.from("wallet_entries").select("available_at").eq("purchase_id", row.id)
      .eq("kind", "bonus").gt("amount_cents", 0).order("available_at", { ascending: false, nullsFirst: false }).limit(1);
    // MESITA-6162: a failed read is logged; the answer then carries no bonus time.
    if (bonusErr) console.error("[consumer-voucher-purchase-get] bonus_read", JSON.stringify({ purchase_id: row.id, error: bonusErr.message }));
    bonusAt = (data as Array<{ available_at: string | null }> | null)?.[0]?.available_at ?? null;
  }
  return json({
    ok: true,
    purchase_id: row.id,
    status,
    ticket_status: purchaseTicketStatus(status, stored, bonusAt, Date.now()),
    voucher: row.voucher,
    origin: stored?.origin ?? null,
    bonus_available_at: bonusAt,
  });
});
