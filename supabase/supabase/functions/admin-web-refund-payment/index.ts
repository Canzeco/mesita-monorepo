// Supabase Edge Function — admin-web-refund-payment
//
// MESITA-5413 (named by MESITA-3307): Admin › Money issues "Refund". Pato
// refunds one voucher purchase or one payment of any place, in full, through
// the same path as the owner's business-web-refund-payment (money-admin.ts
// refundPurchase / refundPayment): each Stripe refund is keyed by a
// wallet_refund_attempts row (Idempotency-Key) with Stripe-Account, and the
// ledger is written by the same RPCs the Connect receiver calls.
//
// A purchase whose credit the guest already spent, even in part, is refused
// with credit_spent and the amount spent: a full reversal would push the
// guest's balance below zero. Resolve those with the guest and Mark resolved.
//
// Body: { kind: "purchase" | "payment", id: uuid }
// Response: { ok, card_refunded_cents, credit_refunded_cents, status }
// Errors: 400 bad_request · 404 gone · 409 credit_spent (+spent_cents),
//         nothing_to_refund, not_configured · 502 refund_failed (+stripe_code)
//         · 503 not_configured

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import {
  PAYMENT_COLUMNS,
  type PaymentRow,
  PURCHASE_COLUMNS,
  type PurchaseRow,
  type RefundResult,
  refundPayment,
  refundPurchase,
} from "../_shared/wallet/money-admin.ts";
import { purchasesByPaymentIntent } from "../_shared/wallet/purchase-pi.ts";
import { creditStillOwed, spentShortfall } from "../_shared/admin/money-issues.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { errorMessage } from "../_shared/core/errors.ts";

serveJson("admin-web-refund-payment", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { kind, id } = bodyRes.body;
  if ((kind !== "purchase" && kind !== "payment") || !isUuid(id)) {
    return json({ ok: false, code: "bad_request", error: "kind must be purchase or payment, and id an id" }, 400);
  }
  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, code: "not_configured", error: "Stripe is not configured" }, 503);

  const table = kind === "purchase" ? "wallet_purchases" : "wallet_payments";
  const { data, error } = await admin.from(table).select((kind === "purchase" ? PURCHASE_COLUMNS : PAYMENT_COLUMNS) as string)
    .eq("id", id).maybeSingle();
  if (error) return json({ ok: false, error: `${table}: ${error.message}` }, 500);
  if (!data) return json({ ok: false, code: "gone", error: "No such row" }, 404);
  const row = data as unknown as PurchaseRow & PaymentRow;
  if (row.livemode !== paymentsLivemode()) {
    return json({ ok: false, code: "not_configured", error: "That row belongs to the other Stripe mode" }, 409);
  }

  try {
    if (kind === "purchase") {
      // The whole basket refunds together (refundPurchase), so check every row of it.
      const rows = row.stripe_payment_intent_id
        ? await purchasesByPaymentIntent<PurchaseRow>(admin, row.stripe_payment_intent_id, PURCHASE_COLUMNS)
        : [row];
      const ids = (rows.length > 0 ? rows : [row]).map((r) => r.id);
      const { data: entries, error: eErr } = await admin.from("wallet_entries").select("kind, amount_cents").in("purchase_id", ids);
      if (eErr) throw new Error(`wallet_entries: ${eErr.message}`);
      const owed = creditStillOwed((entries ?? []) as { kind: string; amount_cents: number }[]);
      if (owed > 0 && row.consumer_id) {
        const { data: bal, error: bErr } = await admin.rpc("wallet_balance", {
          p_consumer_id: row.consumer_id, p_place_id: row.place_id, p_currency: row.currency, p_livemode: row.livemode,
        });
        if (bErr) throw new Error(`wallet_balance: ${bErr.message}`);
        const b = (Array.isArray(bal) ? bal[0] : bal) as { available_cents: number; pending_cents: number } | null;
        const spent = spentShortfall(owed, b ?? { available_cents: 0, pending_cents: 0 });
        if (spent > 0) {
          return json({
            ok: false,
            code: "credit_spent",
            spent_cents: spent,
            currency: row.currency,
            error: "The guest already spent part of this credit, so a full refund would leave them below zero. Settle it with the guest, then Mark resolved.",
          }, 409);
        }
      }
    }
    const deps = { admin, stripe: stripeClient(key), actor: ctx.user.id };
    const result: RefundResult = kind === "purchase" ? await refundPurchase(deps, row) : await refundPayment(deps, row);
    if (!result.ok) {
      const status = result.code === "refund_failed" ? 502 : 409;
      return json(result, status);
    }
    console.log("money_issue_refund", JSON.stringify({ kind, id, by: ctx.user.id, ...result }));
    return json(result);
  } catch (e) {
    console.error("[admin-web-refund-payment]", JSON.stringify({ kind, id, error: errorMessage(e) }));
    return json({ ok: false, code: "refund_pending_unknown", error: `The refund may or may not have gone through: ${errorMessage(e)}. Reload before trying again.` }, 502);
  }
});
