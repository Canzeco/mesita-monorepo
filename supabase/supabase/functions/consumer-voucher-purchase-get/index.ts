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
// Body: { purchase_id: uuid, special?: true, check?: true }
// Response: { ok: true, purchase_id, status: processing | requires_action |
//   paid | failed | expired (MESITA-5611: a purchase under review that was
//   never paid reads processing, as its ticket_status does), ticket_status (MESITA-5545, the ticket catalog's
//   voucher status: processing | paid_bonus_pending | completed | failed |
//   disputed | refunded), voucher, origin, bonus_available_at (paid only;
//   null otherwise) }
// Refusals: 400 bad_body (field=purchase_id) · 401 sign_in · 404 not_found ·
//   503 payments not configured · 502 stripe_unreachable
//
// MESITA-7718: a Special voucher's purchase (voucher special_small |
// special_big) is answered only to a client that sends `special: true`, and
// only while the flag `special_vouchers` AND money_config.collect_special_share
// are on; then the answer also carries voucher_kind: "special". Otherwise it
// reads 404 not_found, the answer an unknown id gets, and nothing is read at
// Stripe (the settle cron and the Connect receiver still credit it). Every
// other purchase answers exactly as before, with or without the marker.
//
// MESITA-7728, CHECK MY PAYMENT: with `check: true` the read WRITES NOTHING
// (no credit, no release, no bill re-priced; checkPurchase) and the answer
// also carries what is true about the money: payment: confirmed (charged,
// credit written) | charged (Stripe took it, the credit lands by the receiver
// or the cron) | not_charged | unknown (nobody can say yet); can_finish (the
// purchase waits on the guest's bank or wallet: the same request_id sent to
// consumer-voucher-buy finishes it; only ever with not_charged); can_buy_again
// (a new purchase may start: Payments is on and this one ended unpaid). It
// answers the same with Payments on or off. Without `check` nothing changed.
//   Example request:  { "purchase_id": "0f2f4f1e-6a0e-4d0b-8c53-2b1d5a7e9c33", "check": true }
//   Example response: { "ok": true, "purchase_id": "0f2f4f1e-…", "status": "processing",
//     "ticket_status": "processing", "voucher": "voucher_200", "origin": null,
//     "bonus_available_at": null, "payment": "charged", "can_finish": false, "can_buy_again": false }
//
// Example request:
//   { "purchase_id": "0f2f4f1e-6a0e-4d0b-8c53-2b1d5a7e9c33", "special": true }
// Example response:
//   { "ok": true, "purchase_id": "0f2f4f1e-6a0e-4d0b-8c53-2b1d5a7e9c33", "status": "paid",
//     "ticket_status": "paid_bonus_pending", "voucher": "special_small", "origin": null,
//     "bonus_available_at": "2027-02-11T21:04:11.000Z", "voucher_kind": "special" }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { purchaseStore } from "../_shared/wallet/purchase-pi.ts";
import { checkPurchase, type PurchaseCheck, purchaseStatus, purchaseTicketStatus, type StoredPurchase } from "../_shared/wallet/voucher-purchase.ts";
import { capabilityOn } from "../_shared/core/capabilities.ts";
import { paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { requoteLiveBill } from "../_shared/bills/pay-bill.ts";
import { isSpecialVoucher } from "../_shared/wallet/money-state.ts";
import { specialShown } from "../_shared/wallet/special.ts";

serveJson("consumer-voucher-purchase-get", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const purchaseId = bodyRes.body.purchase_id;
  if (!isUuid(purchaseId)) return json({ ok: false, code: "bad_body", field: "purchase_id", error: "purchase_id must be a uuid" }, 400);

  const store = purchaseStore(admin);
  const row = await store.read(purchaseId);
  if (!row || row.consumer_id !== user.id) return json({ ok: false, code: "not_found", error: "No such purchase" }, 404);
  // MESITA-7718: a Special purchase only for a client that asks, gate on.
  const special = isSpecialVoucher(row.voucher);
  if (special && !(await specialShown(admin, bodyRes.body.special))) return json({ ok: false, code: "not_found", error: "No such purchase" }, 404);

  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, error: "Payments are not available right now" }, 503);
  // MESITA-7728: the check reads and never settles.
  const checking = bodyRes.body.check === true;
  let status;
  let check: PurchaseCheck | null = null;
  try {
    if (checking) check = await checkPurchase(store, stripeClient(key), row);
    status = check ? check.status : await purchaseStatus(store, stripeClient(key), row, Date.now());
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
    // MESITA-5422: the credit re-prices a bill waiting on this guest here
    // (a write: never on a check).
    if (!checking) await requoteLiveBill(admin, user.id, row.place_id);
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
    ...(special ? { voucher_kind: "special" } : {}),
    ...(check
      ? {
        payment: check.payment,
        can_finish: check.can_finish,
        can_buy_again: check.payment === "not_charged" && !check.can_finish && (await capabilityOn(admin, "payments")),
      }
      : {}),
  });
});
