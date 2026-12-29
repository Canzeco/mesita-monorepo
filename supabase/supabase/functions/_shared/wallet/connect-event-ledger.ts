// The ledger rows a Connect event names and what a refund or a lost dispute
// reverses on them (MESITA-3460, MESITA-3841, MESITA-5609), split out of
// connect-events.ts (MESITA-7039).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { purchasesByPaymentIntent, spreadGone } from "./purchase-pi.ts";
import { isUuid } from "../places/place-id.ts";
import { stripeObjectId } from "../integrations/stripe/stripe.ts";
import { fromStripeAmount } from "./money.ts";
import { type FeeLedgerRow, recordFeeReturned } from "./fee.ts";
import type { EventDeps } from "./connect-event-shape.ts";

export type LedgerRow = { kind: "purchase" | "payment"; id: string };

/** True when a session's metadata names a purchase or a payment by something
 *  that is not a uuid: the place's own sale on the same Stripe account, never
 *  one of Mesita's (MESITA-8110). Asking Postgres for that id would fail, and
 *  Stripe would retry the event for days. */
export function sessionNotOurs(session: Record<string, unknown>): boolean {
  const meta = (session.metadata ?? {}) as Record<string, unknown>;
  const id = typeof meta.payment_id === "string" ? meta.payment_id : meta.purchase_id;
  return typeof id === "string" && !isUuid(id);
}

/** The ledger row a session names: metadata first, the stored session id
 *  second (a completed event can arrive before the id is stored). */
export async function resolveSession(admin: SupabaseClient, session: Record<string, unknown>): Promise<LedgerRow | null> {
  const meta = (session.metadata ?? {}) as Record<string, unknown>;
  if (typeof meta.payment_id === "string") return { kind: "payment", id: meta.payment_id };
  if (typeof meta.purchase_id === "string") return { kind: "purchase", id: meta.purchase_id };
  const sessionId = typeof session.id === "string" ? session.id : null;
  if (!sessionId) return null;
  const [p, y] = await Promise.all([
    admin.from("wallet_purchases").select("id").eq("stripe_checkout_session_id", sessionId).maybeSingle(),
    admin.from("wallet_payments").select("id").eq("stripe_checkout_session_id", sessionId).maybeSingle(),
  ]);
  if (p.error) throw new Error(`purchases_read: ${p.error.message}`);
  if (y.error) throw new Error(`payments_read: ${y.error.message}`);
  if (p.data) return { kind: "purchase", id: (p.data as { id: string }).id };
  if (y.data) return { kind: "payment", id: (y.data as { id: string }).id };
  return null;
}

/** The ledger row that owns a PaymentIntent: a purchase (a basket's lead,
 *  MESITA-3841) or a payment. */
export async function rowByPaymentIntent(admin: SupabaseClient, pi: string): Promise<LedgerRow | null> {
  const [p, y] = await Promise.all([
    admin.from("wallet_purchases").select("id").eq("stripe_payment_intent_id", pi).is("basket_lead_id", null).maybeSingle(),
    admin.from("wallet_payments").select("id").eq("stripe_payment_intent_id", pi).maybeSingle(),
  ]);
  if (p.error) throw new Error(`purchases_read: ${p.error.message}`);
  if (y.error) throw new Error(`payments_read: ${y.error.message}`);
  if (p.data) return { kind: "purchase", id: (p.data as { id: string }).id };
  if (y.data) return { kind: "payment", id: (y.data as { id: string }).id };
  return null;
}

/** The payment a Mesita PaymentIntent pays: metadata.payment_id first,
 *  then the stored PI id (MESITA-3568). */
export async function paymentForIntent(
  admin: SupabaseClient,
  meta: Record<string, unknown>,
  piId: string,
): Promise<{ id: string; sessionId: string | null } | null> {
  const cols = "id, stripe_checkout_session_id";
  const byMeta = typeof meta.payment_id === "string" && /^[0-9a-f-]{36}$/i.test(meta.payment_id)
    ? await admin.from("wallet_payments").select(cols).eq("id", meta.payment_id).maybeSingle()
    : null;
  if (byMeta?.error) throw new Error(`payments_read: ${byMeta.error.message}`);
  let data = byMeta?.data ?? null;
  if (!data) {
    const byPi = await admin.from("wallet_payments").select(cols).eq("stripe_payment_intent_id", piId).maybeSingle();
    if (byPi.error) throw new Error(`payments_read: ${byPi.error.message}`);
    data = byPi.data;
  }
  if (!data) return null;
  const r = data as { id: string; stripe_checkout_session_id: string | null };
  return { id: r.id, sessionId: r.stripe_checkout_session_id };
}

/** What the ledger must count as gone from a charge: Stripe's cumulative
 *  amount_refunded plus what lost disputes took, never past the charge. */
export function goneCents(charge: Record<string, unknown>, refunded: number, lost: number): number {
  // Stripe's whole yen back to the ledger's hundredths (MESITA-3923).
  const cur = typeof charge.currency === "string" ? charge.currency : null;
  const total = fromStripeAmount(refunded + lost, cur);
  return typeof charge.amount === "number" ? Math.min(fromStripeAmount(charge.amount, cur), total) : total;
}

/** The refund RPC for a ledger row; an error or a refusal throws, so the
 *  event answers 500 and Stripe retries. The RPC is the last write. */
async function refundRow(
  admin: SupabaseClient,
  row: LedgerRow,
  amount: number,
  reason?: "dispute_lost",
): Promise<{ ok?: boolean; outcome?: string; code?: string; status?: string }> {
  const fn = row.kind === "purchase" ? "wallet_refund_purchase" : "wallet_refund_payment";
  const idArg = row.kind === "purchase" ? "p_purchase_id" : "p_payment_id";
  const args: Record<string, unknown> = { [idArg]: row.id, p_amount_refunded: amount };
  if (reason) args.p_reason = reason;
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  const res = data as { ok?: boolean; outcome?: string; code?: string; status?: string } | null;
  if (!res?.ok) throw new Error(`${fn}: ${res?.code ?? "unknown"}`);
  return res;
}

/** What is gone from a charge, on its ledger rows. A payment or a single
 *  purchase: one RPC, as always. A basket (MESITA-3841): the cumulative gone
 *  amount spread over its rows in order, one RPC per row with a share. */
export async function refundGone(
  admin: SupabaseClient,
  row: LedgerRow,
  pi: string,
  gone: number,
  reason?: "dispute_lost",
): Promise<{ outcome?: string; status?: string; basket?: number }> {
  if (row.kind === "purchase") {
    const rows = await purchasesByPaymentIntent(admin, pi);
    if (rows.length > 1) {
      let status: string | undefined;
      for (const share of spreadGone(rows, gone)) {
        if (share.cents <= 0) continue;
        const res = await refundRow(admin, { kind: "purchase", id: share.id }, share.cents, reason);
        if (share.id === row.id || status === undefined) status = res.status;
      }
      return { outcome: "applied", status, basket: rows.length };
    }
  }
  return await refundRow(admin, row, gone, reason);
}

/** What Stripe returned of Mesita's fee on a voucher charge, written on its
 *  rows (MESITA-5609). `feeRef` is the charge's application_fee: none (every
 *  charge while collect_fee is off) reads nothing, here or at Stripe. A
 *  failure throws: the event answers 500 and Stripe retries. */
export async function feeReturned(deps: EventDeps, row: LedgerRow, pi: string, feeRef: unknown): Promise<{ fee_returned_cents?: number }> {
  if (row.kind !== "purchase" || !stripeObjectId(feeRef)) return {};
  const rows = await purchasesByPaymentIntent<FeeLedgerRow & { amount_cents: number }>(
    deps.admin,
    pi,
    "id, amount_cents, application_fee_cents, fee_collected, currency",
  );
  const cents = await recordFeeReturned(deps.admin, deps.stripe, feeRef, rows);
  return cents === null ? {} : { fee_returned_cents: cents };
}

export function paymentIntentOf(obj: Record<string, unknown>): string | null {
  const pi = obj.payment_intent;
  if (typeof pi === "string") return pi;
  if (pi && typeof pi === "object") return String((pi as { id?: unknown }).id ?? "") || null;
  return null;
}
