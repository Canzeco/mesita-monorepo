// consumer-voucher-purchase-get past the session and the body's JSON: one
// purchase's status for its own guest, and with `check: true` what is true
// about its money (MESITA-7728). Here, not in the function's index.ts, so a
// test can drive the whole answer with a fake database and a fake Stripe
// (payments-off.test.ts). The contract is written in the function's header.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { errorMessage } from "../core/errors.ts";
import { isUuid } from "../places/place-id.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { requoteLiveBill } from "../bills/pay-bill.ts";
import { purchaseStore } from "./purchase-pi.ts";
import { purchaseStatus, purchaseTicketStatus, type StoredPurchase } from "./voucher-purchase.ts";
import { checkFields, checkPurchase, type PurchaseCheck } from "./purchase-check.ts";
import { isSpecialVoucher } from "./money-state.ts";
import { specialShown } from "./special.ts";

/** `stripe` is null when payments are not configured (503, after the
 *  purchase was found to be the guest's). With `body.check === true` NOTHING
 *  IS WRITTEN: no credit, no release, no bill re-priced, whatever Stripe says. */
export async function readPurchase(admin: SupabaseClient, userId: string, body: Record<string, unknown>, stripe: StripeCall | null): Promise<Response> {
  const purchaseId = body.purchase_id;
  if (!isUuid(purchaseId)) return json({ ok: false, code: "bad_body", field: "purchase_id", error: "purchase_id must be a uuid" }, 400);

  const store = purchaseStore(admin);
  const row = await store.read(purchaseId);
  if (!row || row.consumer_id !== userId) return json({ ok: false, code: "not_found", error: "No such purchase" }, 404);
  // MESITA-7718: a Special purchase only for a client that asks, gate on.
  const special = isSpecialVoucher(row.voucher);
  if (special && !(await specialShown(admin, body.special))) return json({ ok: false, code: "not_found", error: "No such purchase" }, 404);

  if (!stripe) return json({ ok: false, error: "Payments are not available right now" }, 503);
  // MESITA-7728: the check reads and never settles.
  let status;
  let check: PurchaseCheck | null = null;
  try {
    if (body.check === true) check = await checkPurchase(store, stripe, row);
    status = check ? check.status : await purchaseStatus(store, stripe, row, Date.now());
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
    if (!check) await requoteLiveBill(admin, userId, row.place_id);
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
    ...(check ? await checkFields(admin, check) : {}),
  });
}
