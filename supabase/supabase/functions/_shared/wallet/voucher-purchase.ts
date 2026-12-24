// One voucher purchase's state for its guest, and the guest's own cancel
// (MESITA-5145, the Pay Bill offer): consumer-voucher-purchase-get polls
// a purchase every 5 seconds while the bill's Pay button waits on it, and
// consumer-voucher-cancel is the bill's "Pay by card instead" after 60
// seconds. Neither re-runs a buy gate (replaying the buy body would).
//
// Both settle the same way the other paths do (purchase-pi.ts): a
// PaymentIntent that succeeded is credited here, once (the RPC is
// replay-safe), with both times (what was paid at once, the bonus 3 hours
// later); a canceled one releases the row. A basket (MESITA-3841): the lead
// and every follower move together, and are READ together (MESITA-5645): a
// follower under review that was never paid makes the purchase processing.

import { type PurchaseCardRow, type PurchaseStore } from "./purchase-pi.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { availableAtFor } from "./wallet.ts";
import { type TicketStatusKey, voucherTicketStatus } from "../tickets/catalog.ts";

/** What the guest's screen does next: processing (wait), requires_action
 *  (the bank check, inline), paid (the credit applies), failed or expired
 *  (card pay opens again). */
export type PurchaseStatus = "processing" | "requires_action" | "paid" | "failed" | "expired";

const PAID = new Set(["paid", "refunded", "partly_refunded"]);

/** A stored row's status as the screen reads it, before Stripe; null for a
 *  row still open (Stripe decides). `needs_review` is two stored cases, as in
 *  the catalog's voucherTicketStatus (MESITA-5611): with `paid_at` it was
 *  paid (a refund the credit could not fully cover); without it the settle
 *  gave up and the payment's fate is unknown, so the screen waits
 *  (processing) and never reads paid. Pure. */
export function storedStatus(row: { status: string; paid_at?: string | null }): PurchaseStatus | null {
  if (PAID.has(row.status)) return "paid";
  if (row.status === "needs_review") return row.paid_at ? "paid" : "processing";
  if (row.status === "failed") return "failed";
  if (row.status === "expired") return "expired";
  return null;
}

/** Stripe's PaymentIntent status as the screen reads it. Pure. */
export function intentStatus(status: unknown): PurchaseStatus {
  switch (status) {
    case "succeeded":
      return "paid";
    case "requires_action":
    case "requires_confirmation":
      return "requires_action";
    case "canceled":
      return "failed";
    default:
      return "processing";
  }
}

/** What the catalog's voucher mapper reads of the stored purchase. */
export type StoredPurchase = { status: string; dispute_status?: string | null; paid_at?: string | null };

/** The purchase's status from the ticket catalog (MESITA-5545), beside the
 *  poll's own word. `stored` is the row read AFTER the poll settled it; when
 *  that read failed, or holds a status the catalog does not know, the poll's
 *  answer stands in as the stored status it wrote (paid, failed, expired;
 *  anything else is still open). Only the catalog's mapper decides. Pure. */
export function purchaseTicketStatus(
  poll: PurchaseStatus,
  stored: StoredPurchase | null,
  bonusAvailableAt: string | null,
  nowMs: number,
): TicketStatusKey<"voucher"> {
  const read = (p: StoredPurchase) => voucherTicketStatus({ ...p, bonus_available_at: bonusAvailableAt }, nowMs);
  const fromPoll = poll === "paid" || poll === "failed" || poll === "expired" ? poll : "open";
  return (stored ? read(stored) : null) ?? read({ status: fromPoll }) ?? "processing";
}

async function rowsOf(store: PurchaseStore, lead: PurchaseCardRow): Promise<PurchaseCardRow[]> {
  return [lead, ...(await store.followers(lead.id))];
}

/** One purchase's stored answer from EVERY row of it, the lead first
 *  (MESITA-5645): the replay's rule (replayStatus in voucher-card-gates.ts), so the
 *  poll, the cancel and a repeated buy tap say the same word. A row under
 *  review that was never paid makes the whole purchase processing, whatever
 *  the lead reads. Else the lead's own stored status stands, except a paid
 *  lead with a row still open: null, Stripe decides (a succeeded
 *  PaymentIntent credits the rows left, as the replay does). null too for
 *  an open lead. Pure. */
export function storedPurchaseStatus(rows: ReadonlyArray<{ status: string; paid_at?: string | null }>): PurchaseStatus | null {
  const read = rows.map(storedStatus);
  if (read.includes("processing")) return "processing";
  const lead = read[0] ?? null;
  return lead === "paid" && read.includes(null) ? null : lead;
}

/** Credits the lead and its followers on a succeeded PaymentIntent, with
 *  both times from `nowMs`. */
async function creditAll(store: PurchaseStore, rows: readonly PurchaseCardRow[], pi: string, nowMs: number): Promise<void> {
  for (const r of rows) {
    await store.credit(r.id, pi, availableAtFor(r.voucher, nowMs, "paid"), availableAtFor(r.voucher, nowMs, "bonus"));
  }
}

async function releaseAll(store: PurchaseStore, rows: readonly PurchaseCardRow[], code: string): Promise<void> {
  for (const r of rows) await store.release(r.id, code);
}

/** The purchase's status for its guest, read from every row of it (a
 *  basket's lead and followers, MESITA-5645). A purchase still open with a
 *  PaymentIntent reads it on the place's account: succeeded credits it,
 *  canceled releases it, anything else only answers. A purchase with a row
 *  under review (never paid) answers processing and touches nothing: no
 *  Stripe call, no credit, no release; Admin's retry settle decides it. A
 *  Stripe read that fails answers processing (MESITA-5848). */
export async function purchaseStatus(
  store: PurchaseStore,
  stripe: StripeCall,
  row: PurchaseCardRow,
  nowMs: number,
  opts?: { signal?: AbortSignal },
): Promise<PurchaseStatus> {
  const rows = await rowsOf(store, row);
  const stored = storedPurchaseStatus(rows);
  if (stored) return stored;
  const piId = row.stripe_payment_intent_id;
  if (!piId || !row.stripe_account_id) return storedStatus(row) ?? "processing";
  let pi: Record<string, unknown>;
  try {
    pi = await stripe("GET", `payment_intents/${encodeURIComponent(piId)}`, undefined, {
      stripeAccount: row.stripe_account_id,
      signal: opts?.signal,
    });
  } catch (err) {
    // MESITA-5848: Stripe unreachable (or any failed read) is not an answer
    // about the money: the purchase reads processing, nothing is written, and
    // the next poll reads again. The poll never throws to the screen for it.
    console.error("[voucher-purchase] stripe_read", JSON.stringify({ purchase_id: row.id, error: err instanceof Error ? err.message : String(err) }));
    return "processing";
  }
  const status = intentStatus(pi.status);
  if (status === "paid") await creditAll(store, rows, piId, nowMs);
  if (status === "failed") await releaseAll(store, rows, "pi_canceled");
  return status;
}

/** MESITA-7728, "check my payment": what is TRUE about one purchase's money,
 *  for a guest who was mid-purchase (also while Payments is off, and after the
 *  app was closed). Four states, and nothing between them:
 *    confirmed    charged, and the credit is written
 *    charged      Stripe took the money; the credit is not written yet (the
 *                 Connect receiver or the settle cron writes it)
 *    not_charged  no money was taken: the purchase failed, expired, was
 *                 cancelled, or still waits on the guest's bank or wallet
 *    unknown      nobody can say yet: the bank is deciding, Stripe could not
 *                 be read, the row has no PaymentIntent yet, or the purchase
 *                 is under review and was never paid
 *  `can_finish`: the purchase is open and waits on the guest (the bank's
 *  check, the wallet sheet): the same request id sent again finishes it. Only
 *  ever true with not_charged; never with unknown, so a screen that follows
 *  it draws no pay button while the money's fate is not known. */
export type PaymentTruth = "confirmed" | "charged" | "not_charged" | "unknown";
export type PurchaseCheck = { payment: PaymentTruth; can_finish: boolean; status: PurchaseStatus };

const WAITS_ON_GUEST = new Set(["requires_action", "requires_confirmation", "requires_payment_method"]);

/** One PaymentIntent status as the check reads it. Pure. */
export function intentTruth(status: unknown): PurchaseCheck {
  if (status === "succeeded") return { payment: "charged", can_finish: false, status: "processing" };
  if (status === "canceled") return { payment: "not_charged", can_finish: false, status: "failed" };
  if (typeof status === "string" && WAITS_ON_GUEST.has(status)) return { payment: "not_charged", can_finish: true, status: "requires_action" };
  return { payment: "unknown", can_finish: false, status: "processing" };
}

/** THE CHECK WRITES NOTHING (MESITA-7728). It reads the purchase's rows and,
 *  while they are open, its PaymentIntent on the place's account: no credit,
 *  no release, no cancel, whatever Stripe says. It takes only the store's
 *  reads, so it cannot write. Settling stays with the paths that own it (the
 *  receiver, the cron, the poll, the buy's replay), none of which reads a
 *  capability: a payment taken while Payments is off still lands. A failed
 *  Stripe read is `unknown`, never thrown. */
export async function checkPurchase(
  store: Pick<PurchaseStore, "followers">,
  stripe: StripeCall,
  row: PurchaseCardRow,
  opts?: { signal?: AbortSignal },
): Promise<PurchaseCheck> {
  const stored = storedPurchaseStatus([row, ...(await store.followers(row.id))]);
  if (stored === "paid") return { payment: "confirmed", can_finish: false, status: "paid" };
  if (stored === "failed" || stored === "expired") return { payment: "not_charged", can_finish: false, status: stored };
  const unknown: PurchaseCheck = { payment: "unknown", can_finish: false, status: "processing" };
  if (stored) return unknown;
  const piId = row.stripe_payment_intent_id;
  if (!piId || !row.stripe_account_id) return unknown;
  try {
    const pi = await stripe("GET", `payment_intents/${encodeURIComponent(piId)}`, undefined, {
      stripeAccount: row.stripe_account_id,
      signal: opts?.signal,
    });
    return intentTruth(pi.status);
  } catch (err) {
    console.error("[voucher-purchase] check_read", JSON.stringify({ purchase_id: row.id, error: err instanceof Error ? err.message : String(err) }));
    return unknown;
  }
}

type CancelResult = { result: "cancelled" | "credited" } | { result: "in_progress" };

/** The guest's "Pay by card instead": cancel the PaymentIntent on the place's
 *  account FIRST, then release the row only when Stripe says canceled. A
 *  PaymentIntent that already succeeded is credited and answers credited
 *  (the guest's credit applies to the bill); one still processing at the
 *  bank, or with any row under review and nothing paid, answers in_progress
 *  (the screen keeps waiting). A row with no PaymentIntent yet is released. Idempotent. */
export async function cancelPurchase(
  store: PurchaseStore,
  stripe: StripeCall,
  row: PurchaseCardRow,
  nowMs: number,
): Promise<CancelResult> {
  const rows = await rowsOf(store, row);
  // Under review, never paid, on any row of the purchase (MESITA-5611,
  // MESITA-5645): neither credited nor released here; the guest's screen
  // keeps waiting, as the poll says.
  if (storedPurchaseStatus(rows) === "processing") return { result: "in_progress" };
  const stored = storedStatus(row);
  if (stored === "paid") return { result: "credited" };
  if (stored) return { result: "cancelled" };
  const piId = row.stripe_payment_intent_id;
  const account = row.stripe_account_id;
  if (!piId || !account) {
    await releaseAll(store, rows, "guest_cancelled");
    // A twin request may have named a PaymentIntent meanwhile: read again.
    const after = await store.read(row.id);
    if (after && after.status !== "failed" && after.stripe_payment_intent_id) return await cancelPurchase(store, stripe, after, nowMs);
    return { result: "cancelled" };
  }
  const path = `payment_intents/${encodeURIComponent(piId)}`;
  let pi: Record<string, unknown>;
  try {
    pi = await stripe("POST", `${path}/cancel`, { cancellation_reason: "requested_by_customer" }, {
      stripeAccount: account,
      idempotencyKey: `vouchercard-guest-cancel:${row.id}:${piId}`,
    });
  } catch (err) {
    // Stripe refuses to cancel a PaymentIntent that already succeeded (or is
    // processing): read where it stands.
    if (!(err instanceof StripeError) || err.httpStatus !== 400) throw err;
    pi = await stripe("GET", path, undefined, { stripeAccount: account });
  }
  if (pi.status === "succeeded") {
    await creditAll(store, rows, piId, nowMs);
    return { result: "credited" };
  }
  if (pi.status === "canceled") {
    await releaseAll(store, rows, "guest_cancelled");
    return { result: "cancelled" };
  }
  return { result: "in_progress" };
}
