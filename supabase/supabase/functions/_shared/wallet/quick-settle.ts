// How a Quick Checkout purchase becomes paid (MESITA-8110): a voucher bought
// with no account, on Stripe's own page. settleQuick is the ONE settle step.
// The Connect webhook, the settle cron, the return page and the claim all
// call it, so no path can skip a check.
//
// It trusts nothing it was told: it reads the purchase's own session from
// Stripe, on the account stored on the row, and compares the purchase, the
// amount, the currency and the mode. Which purchases are Quick is
// wallet_purchases.paid_by, never a mark on a Stripe object.
//
// wallet_quick_settle then writes everything in one transaction: the credit
// with no owner, what Stripe already gave back or disputes, and the email in
// the queue. The bonus counts from the charge, not from this moment.
//
// A failure of Stripe or of the database throws: the caller answers so that
// it is tried again.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { tellPlace } from "../business/place-live.ts";
import { runInBackground } from "../core/background.ts";
import { errorMessage } from "../core/errors.ts";
import { type StripeCall, stripeObjectId } from "../integrations/stripe/stripe.ts";
import { classifySession } from "./checkout-session.ts";
import { goneCents } from "./connect-event-ledger.ts";
import { correctFeeMark, purchaseStore, recheckLimitAfterCredit } from "./purchase-pi.ts";
import { expireOpenPurchase, failUnpaidReviewSession } from "./purchases.ts";
import { recordStripeFee, stripeFeeStore } from "./stripe-fee.ts";
import { sendVoucherLinkEmails } from "./voucher-link-email.ts";
import { availableAtFor } from "./wallet.ts";

export const QUICK = "quick_checkout";

/** What a list shows where a voucher's guest would be, while nobody took it. */
export const NOT_TAKEN = "Not taken yet";

/** Unclaimed: never "no consumer_id", which a closed account leaves too. */
export function notTaken(row: Record<string, unknown>): boolean {
  return row.paid_by === QUICK && row.claimed_at == null;
}

/** voucher_link_state's answer: the voucher as its link sees it. */
export type LinkState = {
  purchase_id: string;
  place_id: string;
  voucher: string;
  currency: string;
  livemode: boolean;
  state: "waiting" | "expired" | "refunded" | "checking" | "disputed" | "taken" | "ready";
  kind: "credit" | "refund";
  price_left_cents: number;
  bonus_left_cents: number;
  bonus_at: string | null;
  claimed: boolean;
  /** For the server only: no answer carries it. */
  consumer_id: string | null;
  email_status: "waiting" | "pending" | "sent" | "failed" | null;
  email_version: number | null;
};

type QuickRow = {
  id: string;
  paid_by: string | null;
  status: string;
  voucher: string | null;
  amount_cents: number;
  currency: string;
  livemode: boolean;
  stripe_account_id: string | null;
  stripe_checkout_session_id: string | null;
};

export type QuickOutcome =
  /** Paid now, for the first time. */
  | "credited"
  /** Paid before; a refund or a dispute found now was applied. */
  | "already_paid"
  /** Not paid, and Stripe still takes the payment. */
  | "waiting"
  | "expired"
  /** The purchase's own session does not match it: kept for staff. */
  | "mismatch"
  /** An event or a session that is not this purchase's: nothing written. */
  | "ignored"
  | "not_quick";

type QuickDeps = { admin: SupabaseClient; stripe: StripeCall; livemode: boolean };

export async function settleQuick(
  deps: QuickDeps,
  purchaseId: string,
  /** What a Stripe event says of itself: the account it came from and the
   *  session it names. Either one disagreeing with the row is ignored. */
  event: { account?: string; sessionId?: string } = {},
): Promise<QuickOutcome> {
  const { admin, stripe } = deps;
  const { data, error } = await admin.from("wallet_purchases")
    .select("id, paid_by, status, voucher, amount_cents, currency, livemode, stripe_account_id, stripe_checkout_session_id")
    .eq("id", purchaseId).maybeSingle();
  if (error) throw new Error(`quick_purchase_read: ${error.message}`);
  const row = data as QuickRow | null;
  if (row?.paid_by !== QUICK) return "not_quick";

  const stored = row.stripe_checkout_session_id;
  const ignore = (why: string): QuickOutcome => {
    console.error("[quick-settle] ignored", JSON.stringify({ purchase_id: row.id, why }));
    return "ignored";
  };
  if (row.livemode !== deps.livemode) return ignore("livemode");
  if (!row.stripe_account_id || (event.account && event.account !== row.stripe_account_id)) return ignore("account");
  if (stored && event.sessionId && event.sessionId !== stored) return ignore("session");
  const sessionId = stored ?? event.sessionId;
  // No session was ever stored, so nobody was given a page to pay on.
  if (!sessionId) return "waiting";

  const account = row.stripe_account_id;
  const session = await stripe("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`, { expand: ["payment_intent.latest_charge"] }, { stripeAccount: account });
  const verdict = session.id === sessionId
    ? classifySession(session, row.id, { amountCents: row.amount_cents, currency: row.currency, livemode: row.livemode })
    : { kind: "mismatch" as const };

  if (verdict.kind === "mismatch") {
    if (!stored) return ignore("session_mismatch");
    console.error("[quick-settle] mismatch", JSON.stringify({ purchase_id: row.id }));
    const { error: gaveUp } = await admin.rpc("wallet_give_up", { p_kind: "purchase", p_row_id: row.id, p_error: "session_mismatch" });
    if (gaveUp) throw new Error(`wallet_give_up: ${gaveUp.message}`);
    return "mismatch";
  }
  if (verdict.kind === "pending") return "waiting";
  if (verdict.kind === "expired") {
    const res = row.status === "needs_review"
      ? await failUnpaidReviewSession(admin, row.id, sessionId, "session_expired")
      : ["opening", "open"].includes(row.status) ? await expireOpenPurchase(admin, row.id) : null;
    if (res?.error) throw new Error(`quick_expire: ${res.error.message}`);
    return "expired";
  }

  const pi = session.payment_intent as Record<string, unknown> | null;
  const charge = (pi && typeof pi === "object" ? pi.latest_charge : null) as Record<string, unknown> | null;
  if (!verdict.paymentIntent || !charge || typeof charge !== "object" || typeof charge.created !== "number") {
    throw new Error("quick_settle: a paid session without its charge");
  }
  const paidAtMs = charge.created * 1000;
  const dispute = charge.disputed === true ? await readDisputes(stripe, account, String(charge.id)) : null;
  const refunded = typeof charge.amount_refunded === "number" ? charge.amount_refunded : 0;
  const { data: res, error: rpcError } = await admin.rpc("wallet_quick_settle", {
    p_purchase_id: row.id,
    p_session_id: sessionId,
    p_payment_intent: verdict.paymentIntent,
    p_available_at: availableAtFor(row.voucher, paidAtMs, "paid"),
    p_bonus_available_at: availableAtFor(row.voucher, paidAtMs, "bonus"),
    p_gone_cents: goneCents(charge, refunded, dispute?.lost ?? 0),
    p_gone_reason: dispute?.lost ? "dispute_lost" : "refund",
    p_dispute_status: dispute?.status ?? null,
    p_disputed_at: dispute?.at ?? null,
    p_email: emailOf(session),
  });
  if (rpcError) throw new Error(`wallet_quick_settle: ${rpcError.message}`);
  const settled = res as { ok?: boolean; code?: string; outcome?: "credited" | "already_paid" } | null;
  if (settled?.code === "session_mismatch") return ignore("session");
  if (!settled?.ok || !settled.outcome) throw new Error(`wallet_quick_settle: ${settled?.code ?? "unknown"}`);
  if (settled.outcome === "credited") await afterCredit(deps, row.id, account, pi as Record<string, unknown>);
  return settled.outcome;
}

/** What follows a credit, as on every other voucher. The money is already
 *  written: a failure here is logged and never undoes the answer. Nobody is
 *  told that credit arrived, because nobody owns it yet. */
async function afterCredit(deps: QuickDeps, purchaseId: string, account: string, pi: Record<string, unknown>): Promise<void> {
  const { admin, stripe } = deps;
  const piId = stripeObjectId(pi.id) as string;
  // The email first: it is the one a visitor waits for.
  runInBackground(sendVoucherLinkEmails(admin, { purchaseId }));
  const steps: Array<[string, () => Promise<unknown>]> = [
    ["fee_mark", async () => {
      const store = purchaseStore(admin);
      const fee = await store.read(purchaseId);
      if (fee) await correctFeeMark(store, { leadId: purchaseId, piId, rows: [fee], pi });
    }],
    ["stripe_fee", () => recordStripeFee(stripeFeeStore(admin), stripe, { paymentIntent: piId, account })],
    ["tell_place", () => tellPlace(admin, "voucher", purchaseId)],
    ["limit", () => recheckLimitAfterCredit(admin, purchaseId)],
  ];
  for (const [step, run] of steps) {
    try {
      await run();
    } catch (err) {
      console.error("[quick-settle] after_credit", JSON.stringify({ purchase_id: purchaseId, step, error: errorMessage(err) }));
    }
  }
}

/** A dispute that has ended, as wallet_quick_settle lists them. */
const DISPUTE_ENDED = ["won", "lost", "warning_closed", "charge_refunded"];

/** The charge's dispute as Stripe holds it now, and what a lost one took. */
async function readDisputes(stripe: StripeCall, account: string, chargeId: string): Promise<{ status: string | null; at: string | null; lost: number }> {
  const readAt = new Date().toISOString();
  const list = await stripe("GET", "disputes", { charge: chargeId, limit: 10 }, { stripeAccount: account });
  const rows = Array.isArray(list.data) ? (list.data as Record<string, unknown>[]) : [];
  // Newest first. One still open decides whether the voucher can be taken,
  // whichever came last.
  const open = rows.find((d) => typeof d.status === "string" && !DISPUTE_ENDED.includes(d.status));
  const last = open ?? rows[0];
  // Beside one that ended, the open one is dated by this read: the stored date
  // is when the other CLOSED, which can be after this one opened.
  const besideEnded = open !== undefined && rows.some((d) => DISPUTE_ENDED.includes(String(d.status)));
  return {
    status: typeof last?.status === "string" ? last.status : null,
    at: besideEnded ? readAt : typeof last?.created === "number" ? new Date(last.created * 1000).toISOString() : null,
    lost: rows.reduce((sum, d) => sum + (d.status === "lost" && typeof d.amount === "number" ? d.amount : 0), 0),
  };
}

function emailOf(session: Record<string, unknown>): string | null {
  const email = (session.customer_details as { email?: unknown } | null | undefined)?.email;
  return typeof email === "string" && email.trim() ? email.trim() : null;
}

/** The voucher as its link sees it, or null when it is not a Quick one. */
export async function readLinkState(admin: SupabaseClient, purchaseId: string): Promise<LinkState | null> {
  const { data, error } = await admin.rpc("voucher_link_state", { p_purchase_id: purchaseId });
  if (error) throw new Error(`voucher_link_state: ${error.message}`);
  return (data as LinkState | null) ?? null;
}
