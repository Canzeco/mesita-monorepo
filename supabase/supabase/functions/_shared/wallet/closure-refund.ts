// MESITA-6355: the closure refund. A place that closed for good: staff refund
// each guest the unspent money they paid, to their card, and cancel the bonus.
//
// The rule (closureRefundPlan, pure):
//   1. A guest's credit at the place is their ledger balance there (every
//      entry, a bonus still pending included). Their purchases' credit is
//      spent oldest first, so what is left belongs to the newest purchases:
//      walking from the newest, each purchase keeps min(what is left of its
//      own credit, what is left of the balance). Credit beyond that (credit
//      sent by another guest) is not a purchase of theirs and stays for staff.
//   2. Within one purchase the bonus is cancelled, not paid: the refund is
//      what is left of it less its bonus still standing, never more than the
//      price not yet refunded. An untouched MX$1,000 + MX$150 refunds
//      MX$1,000; spent MX$500 of it (MX$650 left) refunds MX$500; spent
//      MX$1,100 (MX$50 left) refunds nothing.
//   3. Credit an open bill holds (wallet_payments opening/open) is spoken for:
//      pay_bill_pay spends it without a balance check, so the plan's balance
//      is the ledger less those holds (MESITA-6616). The door refuses while a
//      bill is open anyway (bill_open); the subtraction guards the race.
//   4. After the refunds (wallet_refund_purchase reverses the refunded price
//      and its share of the bonus), what is left of each purchase's credit is
//      the rest of its bonus: wallet_closure_cancel takes it off.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { errorMessage } from "../core/errors.ts";
import { type PurchaseRow, PURCHASE_COLUMNS, type RefundResult, refundPurchase } from "./money-admin.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { readPlaces } from "../places/place-read.ts";

export type ClosurePurchase = {
  id: string;
  amount_cents: number;
  bonus_cents: number;
  refunded_cents: number;
  uncovered_cents: number;
  /** Sum of the purchase's reversal entries, as a positive number. */
  reversed_cents: number;
  created_at: string;
  stripe_payment_intent_id: string | null;
};

export type ClosurePlanRow = {
  id: string;
  stripe_payment_intent_id: string | null;
  /** The purchase's credit still with the guest. */
  unspent_cents: number;
  /** What goes back to the card. */
  refund_cents: number;
  /** The bonus to cancel once the refund is made. */
  bonus_cents: number;
};

export type ClosurePlan = { rows: ClosurePlanRow[]; refund_cents: number; cancel_cents: number };

/** What of a purchase's bonus still stands: its bonus less the share earlier
 *  refunds already reversed (wallet_refund_purchase's own rounding). */
export function bonusStanding(p: ClosurePurchase): number {
  if (p.amount_cents <= 0) return 0;
  return Math.max(0, p.bonus_cents - Math.floor((p.bonus_cents * p.refunded_cents) / p.amount_cents));
}

/** The closure refund of one guest at one place. Pure. `heldCents` is the
 *  credit the guest's open bills hold there; it is never refunded or cancelled. */
export function closureRefundPlan(purchases: ClosurePurchase[], ledgerCents: number, heldCents = 0): ClosurePlan {
  const newestFirst = [...purchases].sort((a, b) =>
    a.created_at === b.created_at ? (a.id < b.id ? 1 : -1) : a.created_at < b.created_at ? 1 : -1
  );
  let left = Math.max(0, Math.floor(ledgerCents) - Math.max(0, Math.floor(heldCents)));
  const rows: ClosurePlanRow[] = [];
  for (const p of newestFirst) {
    const own = Math.max(0, p.amount_cents + p.bonus_cents - p.reversed_cents - p.uncovered_cents);
    const unspent = Math.min(own, left);
    left -= unspent;
    if (unspent <= 0) continue;
    const bonus = Math.min(bonusStanding(p), unspent);
    const refund = Math.min(Math.max(0, p.amount_cents - p.refunded_cents), unspent - bonus);
    rows.push({ id: p.id, stripe_payment_intent_id: p.stripe_payment_intent_id, unspent_cents: unspent, refund_cents: refund, bonus_cents: unspent - refund });
  }
  return {
    rows,
    refund_cents: rows.reduce((s, r) => s + r.refund_cents, 0),
    cancel_cents: rows.reduce((s, r) => s + r.bonus_cents, 0),
  };
}

/** Each card refund to make: one per charge (a basket's rows share one), with
 *  the charge's total. Pure. */
export function refundsByCharge(plan: ClosurePlan): { purchase_id: string; cents: number }[] {
  const byCharge = new Map<string, { purchase_id: string; cents: number }>();
  for (const r of plan.rows) {
    if (r.refund_cents <= 0) continue;
    const key = r.stripe_payment_intent_id ?? r.id;
    const had = byCharge.get(key);
    if (had) had.cents += r.refund_cents;
    else byCharge.set(key, { purchase_id: r.id, cents: r.refund_cents });
  }
  return [...byCharge.values()];
}

// ── Reads ───────────────────────────────────────────────────────────────

type Guest = { consumer_id: string; place_id: string; currency: string; livemode: boolean };

async function readGuest(admin: SupabaseClient, g: Guest): Promise<{ purchases: (PurchaseRow & { uncovered_cents: number })[]; plan: ClosurePlan }> {
  const { data: rows, error } = await admin
    .from("wallet_purchases")
    .select(`${PURCHASE_COLUMNS}, uncovered_cents`)
    .eq("consumer_id", g.consumer_id)
    .eq("place_id", g.place_id)
    .eq("currency", g.currency)
    .eq("livemode", g.livemode)
    .in("status", ["paid", "partly_refunded"])
    .not("paid_at", "is", null);
  if (error) throw new Error(`wallet_purchases: ${error.message}`);
  const purchases = (rows ?? []) as unknown as (PurchaseRow & { uncovered_cents: number })[];
  const reversed = new Map<string, number>();
  if (purchases.length > 0) {
    const { data: rev, error: rErr } = await admin
      .from("wallet_entries")
      .select("purchase_id, amount_cents")
      .eq("kind", "reversal")
      .in("purchase_id", purchases.map((p) => p.id));
    if (rErr) throw new Error(`wallet_entries: ${rErr.message}`);
    for (const e of (rev ?? []) as { purchase_id: string; amount_cents: number }[]) {
      reversed.set(e.purchase_id, (reversed.get(e.purchase_id) ?? 0) - Number(e.amount_cents));
    }
  }
  const { data: bal, error: bErr } = await admin.rpc("wallet_balance", {
    p_consumer_id: g.consumer_id, p_place_id: g.place_id, p_currency: g.currency, p_livemode: g.livemode,
  });
  if (bErr) throw new Error(`wallet_balance: ${bErr.message}`);
  const b = (Array.isArray(bal) ? bal[0] : bal) as { available_cents: number; pending_cents: number } | null;
  const ledger = Number(b?.available_cents ?? 0) + Number(b?.pending_cents ?? 0);
  const held = await readBillHeld(admin, g);
  const plan = closureRefundPlan(purchases.map((p) => ({
    id: p.id,
    amount_cents: Number(p.amount_cents),
    bonus_cents: Number(p.bonus_cents ?? 0),
    refunded_cents: Number(p.refunded_cents),
    uncovered_cents: Number(p.uncovered_cents ?? 0),
    reversed_cents: reversed.get(p.id) ?? 0,
    created_at: p.created_at,
    stripe_payment_intent_id: p.stripe_payment_intent_id,
  })), ledger, held);
  return { purchases, plan };
}

/** MESITA-6616: credit the guest's open or opening payments (accepted bills)
 *  hold at the place, the same sum wallet_closure_cancel subtracts. */
async function readBillHeld(admin: SupabaseClient, g: Guest): Promise<number> {
  const { data, error } = await admin
    .from("wallet_payments")
    .select("credit_cents")
    .eq("consumer_id", g.consumer_id)
    .eq("place_id", g.place_id)
    .eq("currency", g.currency)
    .eq("livemode", g.livemode)
    .in("status", ["opening", "open"]);
  if (error) throw new Error(`wallet_payments: ${error.message}`);
  return ((data ?? []) as { credit_cents: number }[]).reduce((s, r) => s + Number(r.credit_cents ?? 0), 0);
}

// ── The door ────────────────────────────────────────────────────────────

/** admin-place-closure-refund: one guest, one closed place. */
export async function closureRefund(admin: SupabaseClient, actor: string, placeId: string, consumerId: string): Promise<Response> {
  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, code: "not_configured", error: "Stripe is not configured" }, 503);
  const livemode = paymentsLivemode();

  const { data: place, error: pErr } = await readPlaces(admin, "id, currency, closed_at").eq("id", placeId).maybeSingle();
  if (pErr) return json({ ok: false, error: `places: ${pErr.message}` }, 500);
  if (!place) return json({ ok: false, code: "not_found", error: "No such place" }, 404);
  if (!place.closed_at) {
    return json({ ok: false, code: "place_open", error: "Close the place first: this refund is only for a place that closed for good." }, 409);
  }
  const g: Guest = { consumer_id: consumerId, place_id: placeId, currency: String(place.currency ?? "").toLowerCase(), livemode };

  const { count: holds, error: hErr } = await admin
    .from("wallet_dispute_holds")
    .select("id", { count: "exact", head: true })
    .eq("consumer_id", consumerId).eq("place_id", placeId).eq("status", "held");
  if (hErr) return json({ ok: false, error: `wallet_dispute_holds: ${hErr.message}` }, 500);
  if ((holds ?? 0) > 0) {
    return json({ ok: false, code: "dispute_open", error: "This guest has an open card dispute here. Wait for Stripe's decision, then refund." }, 409);
  }

  // MESITA-6616: an accepted bill holds credit pay_bill_pay will spend without
  // a balance check. Refund only once it is paid or released, as with a dispute.
  const { count: bills, error: wErr } = await admin
    .from("wallet_payments")
    .select("id", { count: "exact", head: true })
    .eq("consumer_id", consumerId).eq("place_id", placeId).eq("livemode", livemode)
    .in("status", ["opening", "open"]);
  if (wErr) return json({ ok: false, error: `wallet_payments: ${wErr.message}` }, 500);
  if ((bills ?? 0) > 0) {
    return json({ ok: false, code: "bill_open", error: "This guest has an open bill here. Wait until the waiter closes or releases it, then refund." }, 409);
  }

  const stripe = stripeClient(key);
  let refunded = 0;
  try {
    const first = await readGuest(admin, g);
    if (first.plan.rows.length === 0) {
      return json({ ok: false, code: "nothing_to_refund", error: "This guest holds no credit from their own purchases here." }, 409);
    }
    for (const r of refundsByCharge(first.plan)) {
      const row = first.purchases.find((p) => p.id === r.purchase_id)!;
      const res: RefundResult = await refundPurchase({ admin, stripe, actor, holdSpentCredit: false }, row, r.cents);
      if (!res.ok) {
        const status = res.code === "refund_failed" ? 502 : 409;
        return json({ ok: false, code: res.code, stripe_code: res.stripe_code, refunded_cents: refunded, error: res.error }, status);
      }
      refunded += res.card_refunded_cents;
    }

    // Read again: what is left of each purchase now is its bonus. A row that
    // still owes a refund (a basket spread differently) stops here.
    const after = await readGuest(admin, g);
    if (after.plan.refund_cents > 0) {
      return json({ ok: false, code: "refund_left", refunded_cents: refunded, error: "Part of the refund is still owed. Reload and press Refund again." }, 409);
    }
    let cancelled = 0;
    for (const r of after.plan.rows) {
      const { data, error } = await admin.rpc("wallet_closure_cancel", { p_purchase_id: r.id, p_cents: r.bonus_cents });
      if (error) throw new Error(`wallet_closure_cancel: ${error.message}`);
      const res = (data ?? {}) as { ok?: boolean; code?: string; cancelled_cents?: number };
      if (res.ok !== true) throw new Error(`wallet_closure_cancel: ${String(res.code ?? "failed")}`);
      cancelled += Number(res.cancelled_cents ?? 0);
    }
    console.log("[admin-place-closure-refund]", JSON.stringify({ place_id: placeId, consumer_id: consumerId, refunded_cents: refunded, cancelled_cents: cancelled }));
    return json({ ok: true, refunded_cents: refunded, cancelled_cents: cancelled, currency: g.currency });
  } catch (e) {
    console.error("[admin-place-closure-refund]", JSON.stringify({ place_id: placeId, consumer_id: consumerId, refunded_cents: refunded, error: errorMessage(e) }));
    return json({ ok: false, code: "refund_pending_unknown", refunded_cents: refunded, error: `The refund may be part done: ${errorMessage(e)}. Reload before trying again.` }, 502);
  }
}
