// What Stripe says about a payment of a Commerce debt (MESITA-7128), read
// back and written by one database call, commerce_debt_payment_sync. The
// webhook, the cron, Commerce's own read and a new start all come here: none
// of them trusts an event's payload or a screen, each only names the payment.
//
// The Checkout is on Mesita's OWN account in the PAYMENTS universe
// (PAYMENTS_STRIPE_MODE), the mode every Commerce account carries; Premier's
// key is another universe on the same Stripe account.
//
// "Available" is Stripe's word, never a date that passed: the charge's
// balance transaction is `available`, and after a won dispute so is the money
// Stripe gave back.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { runInBackground } from "../core/background.ts";
import { errorMessage } from "../core/errors.ts";
import { type StripeCall, stripeObjectId } from "../integrations/stripe/stripe.ts";
import { sendRefundNotices } from "../refunds/refund-notices.ts";
import { fromStripeAmount } from "../wallet/money.ts";

/** metadata.mesita_kind of a debt's Checkout, PaymentIntent and charge;
 *  metadata.payment_id names the row. */
export const COMMERCE_DEBT_KIND = "commerce_debt";

/** An open row with no Checkout this old: its start died before Stripe
 *  answered. TWIN of the 2 minutes in commerce_debt_payment_open. */
const SESSIONLESS_DEAD_MS = 2 * 60_000;

export const DEBT_PAYMENT_COLUMNS = "id, status, livemode, currency, created_at, stripe_checkout_session_id";
export type DebtPaymentRow = {
  id: string;
  status: string;
  livemode: boolean;
  currency: string;
  created_at: string;
  stripe_checkout_session_id: string | null;
};

type DisputeFact = { id: string; status: "watch" | "open" | "won" | "lost" | "closed" };
type BalanceFact = {
  available: boolean;
  available_on: string | null;
  currency: string;
  amount_cents: number;
  fee_cents: number | null;
  rate: number | null;
};
/** p_stripe of commerce_debt_payment_sync. */
type DebtFacts = {
  session_id?: string;
  session: "open" | "expired" | "complete";
  paid: boolean;
  amount_cents?: number;
  currency?: string;
  livemode?: boolean;
  payment_intent?: string | null;
  charge?: string | null;
  refunded_cents?: number;
  dispute?: DisputeFact | null;
  balance?: BalanceFact | null;
};

type DebtSyncResult = { status: string; account_status: string; changed: boolean; available_on: string | null };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? v as Obj : null);
const rows = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj).filter((o): o is Obj => o !== null) : []);
const iso = (sec: number) => new Date(sec * 1000).toISOString();

/** One dispute's state as the ledger keeps it. An inquiry (`warning_...`)
 *  moves no money: it is watched until it ends or becomes a dispute. Pure. */
function disputeState(status: unknown): DisputeFact["status"] {
  const s = String(status ?? "");
  if (s === "won" || s === "lost") return s;
  if (s === "warning_closed" || s === "prevented") return "closed";
  return s.startsWith("warning") ? "watch" : "open";
}

/** A charge's disputes as one fact: the worst one. Pure. */
function disputeFact(disputes: Obj[]): DisputeFact | null {
  const all = disputes.map((d) => ({ id: String(d.id ?? ""), status: disputeState(d.status) })).filter((d) => d.id);
  for (const status of ["lost", "open", "watch", "won", "closed"] as const) {
    const hit = all.find((d) => d.status === status);
    if (hit) return hit;
  }
  return null;
}

/** The charge's money on Mesita's balance, and whether Stripe says all of it
 *  is available now: what a dispute took out must be back and available too.
 *  Null while the charge has no balance transaction yet. Pure. */
function balanceFact(charge: Obj | null, disputes: Obj[]): BalanceFact | null {
  const bt = obj(charge?.balance_transaction);
  if (!bt || typeof bt.amount !== "number" || typeof bt.currency !== "string") return null;
  const moves = disputes.flatMap((d) => rows(d.balance_transactions));
  const out = moves.filter((m) => Number(m.amount) < 0).length;
  const back = moves.filter((m) => Number(m.amount) > 0).length;
  const days = [bt, ...moves].map((m) => m.available_on).filter((n): n is number => typeof n === "number");
  const currency = bt.currency.toLowerCase();
  return {
    available: bt.status === "available" && back >= out && moves.every((m) => m.status === "available"),
    available_on: days.length ? iso(Math.max(...days)) : null,
    currency,
    amount_cents: fromStripeAmount(bt.amount, currency),
    // All Stripe kept, a tax on its fee included: what is left is what Mesita has.
    fee_cents: typeof bt.fee === "number" ? fromStripeAmount(bt.fee, currency) : null,
    rate: typeof bt.exchange_rate === "number" ? bt.exchange_rate : null,
  };
}

/** What Stripe says now of one payment's Checkout. Null when the session
 *  names another payment: nothing it says is this row's. */
export async function readDebtFacts(stripe: StripeCall, paymentId: string, sessionId: string): Promise<DebtFacts | null> {
  const session = await stripe("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`, {
    expand: ["payment_intent.latest_charge.balance_transaction"],
  });
  if (obj(session.metadata)?.payment_id !== paymentId) return null;
  if (session.payment_status !== "paid") {
    return { session_id: sessionId, session: session.status === "expired" ? "expired" : "open", paid: false };
  }
  const pi = obj(session.payment_intent);
  const piId = stripeObjectId(session.payment_intent);
  const charge = obj(pi?.latest_charge);
  const currency = String(session.currency ?? "").toLowerCase();
  // Disputes are listed whatever `charge.disputed` says: an inquiry is one.
  const disputes = piId ? rows((await stripe("GET", "disputes", { payment_intent: piId, limit: 10 })).data) : [];
  return {
    session_id: sessionId,
    session: "complete",
    paid: true,
    amount_cents: fromStripeAmount(Number(session.amount_total), currency),
    currency,
    livemode: session.livemode === true,
    payment_intent: piId,
    charge: stripeObjectId(pi?.latest_charge),
    refunded_cents: fromStripeAmount(Number(charge?.amount_refunded ?? 0), currency),
    dispute: disputeFact(disputes),
    balance: balanceFact(charge, disputes),
  };
}

async function write(admin: SupabaseClient, paymentId: string, facts: DebtFacts): Promise<DebtSyncResult & { drop_session: string | null }> {
  const { data, error } = await admin.rpc("commerce_debt_payment_sync", { p_payment_id: paymentId, p_stripe: facts });
  if (error) throw new Error(`commerce_debt_payment_sync: ${error.message}`);
  const r = (data ?? {}) as Obj;
  if (r.ok !== true) throw new Error(`commerce_debt_payment_sync: ${String(r.code ?? "no answer")}`);
  return {
    status: String(r.status),
    account_status: String(r.account_status),
    changed: r.changed === true,
    available_on: typeof r.available_on === "string" ? r.available_on : null,
    drop_session: typeof r.drop_session === "string" ? r.drop_session : null,
  };
}

/** Ends a Checkout at Stripe. False: Stripe refused (paid, or already over),
 *  so what it is now has to be read. */
export async function endCheckout(stripe: StripeCall, sessionId: string): Promise<boolean> {
  try {
    await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
    return true;
  } catch (err) {
    console.error("[commerce-debt] expire_refused", JSON.stringify({ session_id: sessionId, error: errorMessage(err) }));
    return false;
  }
}

/** Reads one payment at Stripe and writes it. `sessionId` is the one an event
 *  named, for a row whose start died before storing it. Null: nothing to read
 *  yet, or the Checkout is another payment's. */
export async function syncDebtPayment(
  admin: SupabaseClient,
  stripe: StripeCall,
  row: Pick<DebtPaymentRow, "id" | "stripe_checkout_session_id">,
  sessionId: string | null = null,
): Promise<DebtSyncResult | null> {
  const id = row.stripe_checkout_session_id ?? sessionId;
  if (!id) return null;
  const facts = await readDebtFacts(stripe, row.id, id);
  if (!facts) {
    console.error("[commerce-debt] session_mismatch", JSON.stringify({ payment_id: row.id, session_id: id }));
    return null;
  }
  const { drop_session, ...result } = await write(admin, row.id, facts);
  if (drop_session) await endCheckout(stripe, drop_session);
  if (result.changed) {
    console.log("[commerce-debt] synced", JSON.stringify({ payment_id: row.id, ...result }));
    // MESITA-7131: the guests hear that the restaurant paid.
    if (["clearing", "settled"].includes(result.account_status)) runInBackground(sendRefundNotices(admin, { debtPaymentId: row.id }));
  }
  return result;
}

/** Closes an open payment whose Checkout never opened. */
export async function releaseDebtPayment(admin: SupabaseClient, paymentId: string): Promise<void> {
  await write(admin, paymentId, { session: "expired", paid: false });
}

/** cron-wallet-settle's part: every payment Stripe may have news of. This is
 *  what turns clearing into settled, and the net under a lost event. One bad
 *  row never holds the others, and no row starts past the deadline. */
export async function runDebtTick(
  deps: { admin: SupabaseClient; stripe: StripeCall; livemode: boolean; now: () => number },
  limits: { rows: number; deadlineMs: number } = { rows: 20, deadlineMs: 15_000 },
): Promise<{ rows: number; changed: number; failed: number }> {
  const { admin, stripe } = deps;
  const { data, error } = await admin.rpc("commerce_debt_payments_due", { p_livemode: deps.livemode, p_limit: limits.rows });
  if (error) throw new Error(`commerce_debt_payments_due: ${error.message}`);
  const due = (data ?? []) as DebtPaymentRow[];
  const end = deps.now() + limits.deadlineMs;
  const report = { rows: due.length, changed: 0, failed: 0 };
  for (const row of due) {
    if (deps.now() > end) break;
    try {
      const session = row.stripe_checkout_session_id;
      if (!session) {
        if (deps.now() - Date.parse(row.created_at) > SESSIONLESS_DEAD_MS) await releaseDebtPayment(admin, row.id);
        continue;
      }
      let result = await syncDebtPayment(admin, stripe, row);
      // The debt went away while the Checkout was open: nobody should pay it.
      if (result?.status === "open" && !["payment_due", "in_collection"].includes(result.account_status)) {
        await endCheckout(stripe, session);
        result = await syncDebtPayment(admin, stripe, row);
      }
      if (result?.changed) report.changed++;
    } catch (err) {
      report.failed++;
      console.error("[commerce-debt] tick_row", JSON.stringify({ payment_id: row.id, error: errorMessage(err) }));
    }
  }
  return report;
}
