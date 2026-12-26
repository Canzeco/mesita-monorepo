// The Premier Refill purchase ledger (MESITA-3168): the premier_refill_purchases
// row, how it settles and what Stripe says after the sale. What a sale is
// (tiers, prices, the check, the Checkout params) is premier-purchase.ts.
//
// Three runners settle one purchase through settleRefillPurchase: Stripe's
// webhook on Mesita's own account (webhook-stripe-platform-event,
// MESITA-5672), consumer-premier-refill-get on Checkout's return, and
// cron-premier-sync for what neither reached. A refund or a dispute made in
// Stripe stamps the row (stampRefillPurchase); the days stay as they are.
// A granted purchase paid with a partner code records the partner's
// commission (MESITA-5768, _shared/partners/commission.ts).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { CHECKOUT_TTL_SEC } from "./boost.ts";
import { readCheckoutSession } from "../wallet/checkout-session.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { commissionStep } from "../partners/commission.ts";
import { fromRefillPurchase } from "../partners/commission-rules.ts";
import { refillLabel, shortDay } from "./premier-purchase.ts";

// ── Settling ───────────────────────────────────────────────────────────────

export type PurchaseStatus = "open" | "expired" | "paid" | "granted" | "refunded" | "refund_needed" | "disputed";

export type RefillPurchase = {
  id: string;
  place_id: string;
  tier: number;
  amount_cents: number;
  currency: string;
  livemode: boolean;
  status: PurchaseStatus;
  stripe_checkout_session_id: string | null;
  stripe_payment_intent_id: string | null;
  refusal_code: string | null;
  ends_at: string | null;
  created_at: string;
  /** MESITA-5752: the partner code paid with; then amount_cents = list − discount. */
  partner_code?: string | null;
  list_amount_cents?: number | null;
  discount_cents?: number;
};

export const PURCHASE_COLUMNS =
  "id, place_id, tier, amount_cents, currency, livemode, status, stripe_checkout_session_id, stripe_payment_intent_id, refusal_code, ends_at, created_at, partner_code, list_amount_cents, discount_cents";

/** One line per status, for the guest. */
export function purchaseLine(p: { status: PurchaseStatus; tier: number; ends_at: string | null }): string {
  switch (p.status) {
    case "open":
      return "Waiting for payment";
    case "expired":
      return "Checkout expired, nothing charged";
    case "paid":
      return "Paid — the Upgrade is being added";
    case "granted":
      return p.ends_at ? `Added: ${refillLabel(p.tier)} until ${shortDay(p.ends_at)}` : `Added: ${refillLabel(p.tier)}`;
    case "refunded":
      return "Refunded";
    case "refund_needed":
      return "Paid — we will refund you";
    case "disputed":
      return "Payment disputed";
  }
}

export const refundKey = (purchaseId: string) => `refill-refund-${purchaseId}`;

/** Settles one open or paid purchase against Stripe and answers its status
 *  after. Idempotent: each status moves only from the one before it
 *  (conditional updates), the days are written once (replay key), and a
 *  refund carries one Idempotency-Key per purchase. premier_refill_settle
 *  reads the row's kind: an upgrade goes through premier_upgrade_apply, a
 *  new or renewed pack through premier_add_days, both keyed purchase:<id>.
 *  The session must carry the amount the row stored, the quote included. */
export async function settleRefillPurchase(
  admin: SupabaseClient,
  stripe: StripeCall,
  purchase: RefillPurchase,
  nowMs: number,
): Promise<PurchaseStatus> {
  if (purchase.status !== "open" && purchase.status !== "paid") return purchase.status;
  let paymentIntent = purchase.stripe_payment_intent_id;

  if (purchase.status === "open") {
    const sessionId = purchase.stripe_checkout_session_id;
    if (!sessionId) {
      // No session was ever stored: nothing can be paid. Past the Checkout
      // window it is closed so it stops being read.
      if (nowMs - Date.parse(purchase.created_at) > CHECKOUT_TTL_SEC * 1000) {
        return await expire(admin, purchase.id) ? "expired" : "open";
      }
      return "open";
    }
    // A discounted row must add up: the list less the discount is what it
    // stored, and the session must charge exactly that (MESITA-5752).
    if (
      purchase.partner_code &&
      (purchase.list_amount_cents == null || purchase.list_amount_cents - (purchase.discount_cents ?? 0) !== purchase.amount_cents)
    ) {
      console.error("[premier-refill] session_mismatch", JSON.stringify({ purchase_id: purchase.id, why: "discount" }));
      return "open"; // an internal inconsistency is no Stripe verdict: never closed, the session may be paid
    }
    const verdict = await readCheckoutSession(stripe, sessionId, purchase.id, {
      amountCents: purchase.amount_cents,
      currency: purchase.currency,
      livemode: purchase.livemode,
    });
    if (verdict.kind === "mismatch") {
      console.error("[premier-refill] session_mismatch", JSON.stringify({ purchase_id: purchase.id, session_id: sessionId }));
      return await closeStaleMismatch(admin, stripe, purchase, sessionId, nowMs);
    }
    if (verdict.kind === "pending") return "open";
    if (verdict.kind === "expired") return await expire(admin, purchase.id) ? "expired" : "open";
    paymentIntent = verdict.paymentIntent;
  }

  const { data, error } = await admin.rpc("premier_refill_settle", {
    p_purchase_id: purchase.id,
    p_payment_intent: paymentIntent,
  });
  if (error) throw new Error(`refill_settle: ${error.message}`);
  const res = (data ?? {}) as { outcome?: string; code?: string };
  console.log(JSON.stringify({ purchase_id: purchase.id, place: purchase.place_id, tier: purchase.tier, outcome: res.outcome, code: res.code ?? null }));
  if (res.outcome === "granted") {
    // MESITA-5768: a purchase paid with a partner code owes its partner the
    // commission (never throws; the cron retries).
    if (purchase.partner_code) {
      await commissionStep(admin, stripe, fromRefillPurchase({ ...purchase, stripe_payment_intent_id: paymentIntent, status: "granted" }));
    }
    return "granted";
  }
  if (res.outcome !== "refused") return (res.outcome as PurchaseStatus) ?? "paid";

  // Refused at settle: the guest paid for days the place can't take.
  if (purchase.livemode || !paymentIntent) {
    return await moveFromPaid(admin, purchase.id, "refund_needed");
  }
  try {
    await stripe(
      "POST",
      "refunds",
      { payment_intent: paymentIntent, metadata: { mesita_kind: "premier_refill", purchase_id: purchase.id } },
      { idempotencyKey: refundKey(purchase.id) },
    );
  } catch (err) {
    console.error("[premier-refill] refund_failed", JSON.stringify({ purchase_id: purchase.id, error: String(err) }));
    return await moveFromPaid(admin, purchase.id, "refund_needed");
  }
  return await moveFromPaid(admin, purchase.id, "refunded");
}

// ── What Stripe says after the sale (MESITA-5672) ──────────────────────────

/** One purchase by its id, or by the PaymentIntent that paid it. */
export async function readRefillPurchase(
  admin: SupabaseClient,
  by: { id: string } | { paymentIntent: string },
): Promise<RefillPurchase | null> {
  const q = admin.from("premier_refill_purchases").select(PURCHASE_COLUMNS);
  const { data, error } = await ("id" in by ? q.eq("id", by.id) : q.eq("stripe_payment_intent_id", by.paymentIntent)).maybeSingle();
  if (error) throw new Error(`refill_read: ${error.message}`);
  return (data as RefillPurchase | null) ?? null;
}

/** Why a row reads refunded when Stripe, not a refusal at settle, said so. */
const REFUNDED_IN_STRIPE = "refunded_in_stripe";

/** The statuses a refund or a dispute made in Stripe may stamp over: the
 *  money was charged. An open row is not settled yet (the caller retries);
 *  expired never charged. A dispute also lands on a refunded row. */
export const REFILL_STAMP_FROM: Record<"refunded" | "disputed", readonly PurchaseStatus[]> = {
  refunded: ["paid", "granted", "refund_needed"],
  disputed: ["paid", "granted", "refund_needed", "refunded"],
};

/** `purchase.status` → refunded | disputed, one conditional UPDATE; false
 *  when the row had moved. A refunded row needs a refusal_code (the table's
 *  check): the one a refusal left is kept, else REFUNDED_IN_STRIPE. The days
 *  a granted pack wrote are not taken back here. */
export async function stampRefillPurchase(
  admin: SupabaseClient,
  purchase: Pick<RefillPurchase, "id" | "status" | "refusal_code">,
  to: "refunded" | "disputed",
): Promise<boolean> {
  const patch: Record<string, unknown> = { status: to, updated_at: new Date().toISOString() };
  if (to === "refunded" && !purchase.refusal_code) patch.refusal_code = REFUNDED_IN_STRIPE;
  const { data, error } = await admin
    .from("premier_refill_purchases")
    .update(patch)
    .eq("id", purchase.id)
    .eq("status", purchase.status)
    .select("id");
  if (error) throw new Error(`refill_${to}: ${error.message}`);
  return (data ?? []).length > 0;
}

/** A new refill purchase row; answers its id. */
export async function insertRefillPurchase(admin: SupabaseClient, row: Record<string, unknown>) {
  return await admin
    .from("premier_refill_purchases")
    .insert(row)
    .select("id")
    .single();
}

/** Stores the Checkout session the purchase settles through, only while the
 *  purchase is still open. `written` false means another start expired the
 *  row meanwhile: the session must not be handed out, since a payment on an
 *  expired purchase is never granted. */
export async function setRefillSession(admin: SupabaseClient, id: string, sessionId: string) {
  const { data, error } = await admin
    .from("premier_refill_purchases")
    .update({ stripe_checkout_session_id: sessionId, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "open")
    .select("id");
  return { error, written: Array.isArray(data) && data.length > 0 };
}

/** open → expired when the Checkout never opened (the start door's fallback). */
export async function expireOpenRefill(admin: SupabaseClient, id: string) {
  return await admin.from("premier_refill_purchases").update({ status: "expired", updated_at: new Date().toISOString() })
    .eq("id", id).eq("status", "open");
}

/** A row whose session does not add up is never credited. Within the Checkout
 *  window it stays open (the read repeats). Past it the row ends as expired
 *  only when Stripe reports the session unpaid: a mismatched session that was
 *  paid stays open, so the money never loses its signal (MESITA-6187). */
async function closeStaleMismatch(
  admin: SupabaseClient,
  stripe: StripeCall,
  purchase: RefillPurchase,
  sessionId: string,
  nowMs: number,
): Promise<PurchaseStatus> {
  if (nowMs - Date.parse(purchase.created_at) <= CHECKOUT_TTL_SEC * 1000) return "open";
  const session = await stripe("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`);
  if (session.payment_status !== "unpaid") return "open";
  return await expire(admin, purchase.id) ? "expired" : "open";
}

async function expire(admin: SupabaseClient, id: string): Promise<boolean> {
  const { data, error } = await admin
    .from("premier_refill_purchases")
    .update({ status: "expired", updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "open")
    .select("id");
  if (error) throw new Error(`refill_expire: ${error.message}`);
  return (data ?? []).length > 0;
}

/** paid → `to`, only from paid; answers the status the row holds after. */
async function moveFromPaid(admin: SupabaseClient, id: string, to: "refunded" | "refund_needed"): Promise<PurchaseStatus> {
  const { data, error } = await admin
    .from("premier_refill_purchases")
    .update({ status: to, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "paid")
    .select("status");
  if (error) throw new Error(`refill_${to}: ${error.message}`);
  if ((data ?? []).length > 0) return to;
  const { data: now, error: readErr } = await admin
    .from("premier_refill_purchases")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (readErr) throw new Error(`refill_read: ${readErr.message}`);
  return ((now as { status?: PurchaseStatus } | null)?.status) ?? to;
}
