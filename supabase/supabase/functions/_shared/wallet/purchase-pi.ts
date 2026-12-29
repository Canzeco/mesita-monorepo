// A voucher bought with a saved card (MESITA-3552) or express pay
// (MESITA-4384) is a PaymentIntent on the place's connected account; every
// voucher is since MESITA-4065 (a Checkout only on older rows): this file is how its ledger row
// (wallet_purchases) is read, opened, released and credited, and how the
// three settle paths (the Connect receiver, the cron, the Wallet read) settle
// it by its PaymentIntent. The credit itself is wallet_credit_purchase, the
// same RPC an older row's Checkout settles through, so the voucher and its
// bonus land the same either way.
//
// wallet_purchases.stripe_payment_intent_id is unique among single purchases
// and basket leads (MESITA-3841 shares it with a lead's followers).
// Opening names the PI with a guarded update (opening → open, only while no
// PI and no session are stored); releasing is a guarded update (opening/open
// → failed), so a row Stripe already paid is never failed.
//
// A BASKET (MESITA-3841) is several vouchers on ONE PaymentIntent: one row
// per voucher unit, the first the lead (it carries the tap's request_id and
// is metadata.purchase_id), the others followers (basket_lead_id = the
// lead). openPi names the PI on the lead and every follower at once; each
// row then credits or releases itself, so the settle paths read a follower
// exactly as a lead (its PI's purchase_id is its lead's, not a mismatch).
// What Stripe says is gone from the shared charge is spread over the rows in
// one fixed order (spreadGone).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { tellPlace } from "../business/place-live.ts";
import { runInBackground } from "../core/background.ts";
import { sendCreditArrivedPush } from "./credit-push.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { markPurchaseFeeAtCharge, markPurchaseFeeNotTaken, openPurchasePi, releasePurchase, setPurchasePayWith } from "./purchases.ts";
import { FEE_AT_CHARGE, type FeeRow, intentFollowsRows } from "./fee.ts";

/** How long an in-app voucher PaymentIntent may sit unfinished (a 3-D
 *  Secure check the guest left) before it is cancelled and the row
 *  released, ON A ROW THAT STORES NO WINDOW: one opened before MESITA-5659.
 *  Every purchase since carries its own (pay_window_minutes); read it with
 *  purchasePayWindowMs, never this constant alone. */
export const PURCHASE_PI_TTL_MS = 10 * 60_000;

/** The shortest window a purchase can hold (the key's lower bound,
 *  money-config.ts): a purchase younger than this is inside its window
 *  whatever its row says, so no read is needed to know it. */
export const PURCHASE_PAY_WINDOW_MIN_MS = 5 * 60_000;

/** THE TIME A GUEST HAS TO PAY (MESITA-5659), from the purchase's own row:
 *  wallet_purchases.pay_window_minutes is money_config's
 *  guest_pay_window_minutes as it read when the purchase opened
 *  (wallet_open_purchase writes it once), so a save in Admin › Pricing moves
 *  only the purchases opened after it. Absent or out of range reads the ten
 *  minutes a row had before the key was read. Counted from created_at.
 *  wallet_place_outstanding holds the place's room for this window plus 20
 *  minutes, so the hold outlives the payment. Pure. */
export function purchasePayWindowMs(minutes: unknown): number {
  return typeof minutes === "number" && Number.isInteger(minutes) && minutes >= 5 && minutes <= 120
    ? minutes * 60_000
    : PURCHASE_PI_TTL_MS;
}

export type PurchaseCardRow = {
  id: string;
  status: string;
  consumer_id: string | null;
  place_id: string;
  voucher: string | null;
  amount_cents: number;
  bonus_cents: number;
  stripe_account_id: string | null;
  stripe_checkout_session_id: string | null;
  stripe_payment_intent_id: string | null;
  created_at: string;
  /** MESITA-3841: the basket's lead on a follower; null on a lead or a
   *  single purchase (absent on an older read). */
  basket_lead_id?: string | null;
  /** MESITA-4384: card | express (absent on an older read: card). */
  pay_source?: string | null;
  /** MESITA-4384: express | apple_pay | google_pay on an express purchase. */
  pay_with?: string | null;
  /** MESITA-5548: Mesita's stored fee, and whether the charge carries it
   *  (application_fee) or not (invoice, the default). fee.ts reads both. */
  application_fee_cents?: number | null;
  fee_collected?: string | null;
  /** MESITA-5611: when the purchase was credited; null while it never was
   *  (absent on an older read: never). Tells a `needs_review` row the settle
   *  gave up on from one a refund left behind. */
  paid_at?: string | null;
  /** MESITA-5659: the minutes the guest has to pay, kept from the open
   *  (null or absent: ten, purchasePayWindowMs). */
  pay_window_minutes?: number | null;
  /** MESITA-8078: "web" on a purchase started on rewards.mesita.ai; null
   *  or absent, the phone app. */
  channel?: string | null;
  /** MESITA-8110: "quick_checkout" on a purchase opened with no owner; its
   *  Checkout session settles it (quick-settle.ts). */
  paid_by?: string | null;
};

const COLUMNS =
  "id, status, consumer_id, place_id, voucher, amount_cents, bonus_cents, stripe_account_id, stripe_checkout_session_id, stripe_payment_intent_id, created_at, basket_lead_id, pay_source, pay_with, application_fee_cents, fee_collected, paid_at, pay_window_minutes, channel, paid_by";

/** The purchase row's writes, behind one seam so the money tests can fake it. */
export type PurchaseStore = {
  read(id: string): Promise<PurchaseCardRow | null>;
  /** A basket lead's followers (MESITA-3841), oldest first; [] on a single
   *  purchase. */
  followers(leadId: string): Promise<PurchaseCardRow[]>;
  /** opening → open naming the PI, on the row and on every follower of it
   *  in one write; true when they all name this PI now (also when a twin
   *  request already stored the same one). */
  openPi(id: string, pi: string): Promise<boolean>;
  /** opening/open → failed with the code; a paid row is left alone. A row
   *  that names a PaymentIntent is released only once that PaymentIntent was
   *  cancelled; `onlyUncharged` (MESITA-6590) fails the row only while it
   *  names none, for a release decided before any charge. */
  release(id: string, code: string, opts?: { onlyUncharged?: boolean }): Promise<void>;
  /** Stripe said succeeded: the voucher and its bonus, once. MESITA-5145:
   *  both times, what was paid (`availableAt`, null = now) and the bonus
   *  (`bonusAvailableAt`, null = never before now + 3 hours, in SQL). */
  credit(id: string, pi: string, availableAt: string | null, bonusAvailableAt: string | null): Promise<"credited" | "already_paid">;
  /** MESITA-4384: the wallet that paid an express purchase, on the row and
   *  every follower of it; only rows whose pay_source is express. */
  payWith?(id: string, wallet: "apple_pay" | "google_pay"): Promise<void>;
  /** MESITA-5548: fee_collected = application_fee on the row and every
   *  follower of it, before their PaymentIntent exists; true when they all
   *  read so afterwards (also when a twin request already marked them). */
  markFee?(id: string): Promise<boolean>;
  /** MESITA-5838: the PaymentIntent `pi` took (or is taking) money without
   *  the fee over rows marked application_fee: the mark goes back to
   *  'invoice' on the row and every follower that names `pi`. Throws on a
   *  failed write. */
  unmarkFee?(id: string, pi: string): Promise<void>;
};

/** MESITA-5134: the Credits Limit again once a credit lands, on EVERY path
 *  that credits (the webhook, the Wallet's read, a saved-card buy). Over the
 *  limit the payment is kept and logged. The vouchers modules read this file
 *  through wallet.ts, so voucher-limit.ts is imported here when needed, not
 *  at load. Never throws. */
export async function recheckLimitAfterCredit(admin: SupabaseClient, purchaseId: string): Promise<void> {
  const { recheckLimitAtSettle } = await import("./voucher-limit.ts");
  await recheckLimitAtSettle(admin, purchaseId);
}

export function purchaseStore(admin: SupabaseClient): PurchaseStore {
  const read = async (id: string): Promise<PurchaseCardRow | null> => {
    const { data, error } = await admin.from("wallet_purchases").select(COLUMNS).eq("id", id).maybeSingle();
    if (error) throw new Error(`purchase_read: ${error.message}`);
    return (data as PurchaseCardRow | null) ?? null;
  };
  const followers = async (leadId: string): Promise<PurchaseCardRow[]> => {
    const { data, error } = await admin.from("wallet_purchases").select(COLUMNS).eq("basket_lead_id", leadId)
      .order("created_at", { ascending: true }).order("id", { ascending: true });
    if (error) throw new Error(`purchase_followers: ${error.message}`);
    return Array.isArray(data) ? (data as PurchaseCardRow[]) : [];
  };
  return {
    read,
    followers,
    async openPi(id, pi) {
      // The lead and its followers in ONE statement: the follower's
      // PaymentIntent key onto its lead is checked at its end.
      const { error } = await openPurchasePi(admin, id, pi);
      if (error) {
        console.error("[purchase-pi] open_pi", JSON.stringify({ purchase_id: id, error: error.message }));
        return false;
      }
      const [row, rest] = await Promise.all([read(id), followers(id)]);
      return row?.stripe_payment_intent_id === pi && rest.every((f) => f.stripe_payment_intent_id === pi);
    },
    async release(id, code, opts) {
      const { error } = await releasePurchase(admin, id, code.slice(0, 64), opts);
      if (error) throw new Error(`purchase_release: ${error.message}`);
    },
    async credit(id, pi, availableAt, bonusAvailableAt) {
      const { data, error } = await admin.rpc("wallet_credit_purchase", {
        p_purchase_id: id,
        p_payment_intent: pi,
        p_available_at: availableAt,
        p_bonus_available_at: bonusAvailableAt,
      });
      if (error) throw new Error(`wallet_credit_purchase: ${error.message}`);
      const res = data as { ok?: boolean; outcome?: string; code?: string } | null;
      if (!res?.ok) throw new Error(`wallet_credit_purchase: ${res?.code ?? "unknown"}`);
      if (res.outcome === "already_paid") return "already_paid";
      // MESITA-5806: the place's open Monitor shows the new voucher.
      await tellPlace(admin, "voucher", id);
      // MESITA-5757: the guest's phone hears that the credit arrived.
      runInBackground(sendCreditArrivedPush(admin, res));
      await recheckLimitAfterCredit(admin, id);
      return "credited";
    },
    async payWith(id, wallet) {
      const { error } = await setPurchasePayWith(admin, id, wallet);
      if (error) throw new Error(`purchase_pay_with: ${error.message}`);
    },
    async markFee(id) {
      const { error } = await markPurchaseFeeAtCharge(admin, id);
      if (error) {
        console.error("[purchase-pi] mark_fee", JSON.stringify({ purchase_id: id, error: error.message }));
        return false;
      }
      const [row, rest] = await Promise.all([read(id), followers(id)]);
      return row?.fee_collected === FEE_AT_CHARGE && rest.every((f) => f.fee_collected === FEE_AT_CHARGE);
    },
    async unmarkFee(id, pi) {
      const { error } = await markPurchaseFeeNotTaken(admin, id, pi);
      if (error) throw new Error(`purchase_unmark_fee: ${error.message}`);
    },
  };
}

// ── Which wallet paid (MESITA-4384) ────────────────────────────────────────

/** apple_pay | google_pay from a PaymentIntent whose latest_charge is
 *  expanded; null when it is not (or the charge is a plain card). Pure. */
export function walletOfIntent(pi: Record<string, unknown>): "apple_pay" | "google_pay" | null {
  const charge = pi.latest_charge;
  if (!charge || typeof charge !== "object") return null;
  const details = (charge as Record<string, unknown>).payment_method_details as Record<string, unknown> | undefined;
  const card = details?.card as Record<string, unknown> | undefined;
  const wallet = (card?.wallet as Record<string, unknown> | undefined)?.type;
  return wallet === "apple_pay" || wallet === "google_pay" ? wallet : null;
}

/** THE one writer of an express purchase's wallet (pay_with), called by
 *  every settler right after a credit: the buy's replay, the receiver, the
 *  cron and the Wallet read. Idempotent. Reads the PI again with
 *  latest_charge expanded when the one in hand is not. A failure is logged,
 *  never thrown: the credit already landed and must stay the answer. */
export async function recordPayWith(
  store: PurchaseStore,
  stripe: StripeCall,
  args: { leadId: string; account: string; pi: Record<string, unknown>; signal?: AbortSignal },
): Promise<"apple_pay" | "google_pay" | null> {
  try {
    let wallet = walletOfIntent(args.pi);
    if (!wallet) {
      const full = await stripe("GET", `payment_intents/${encodeURIComponent(String(args.pi.id))}`, { expand: ["latest_charge"] }, {
        stripeAccount: args.account,
        signal: args.signal,
      });
      wallet = walletOfIntent(full);
    }
    if (wallet && store.payWith) await store.payWith(args.leadId, wallet);
    return wallet;
  } catch (err) {
    console.error("[purchase-pi] pay_with_failed", JSON.stringify({ purchase_id: args.leadId, error: String(err).slice(0, 200) }));
    return null;
  }
}

// ── The fee mark follows the charge (MESITA-5888) ──────────────────────────

/** THE fee check of every settle path: the Wallet read, the cron
 *  (settlePurchaseByPaymentIntent) and the Connect receiver
 *  (connect-event-dispatch.ts voucherIntent), the same rule the buy's replay applies
 *  (voucher-card-steps.ts replayFeeGate, fee.ts intentFollowsRows). A PaymentIntent
 *  that took money (succeeded) or is taking it (processing) without Mesita's
 *  fee, over rows marked with the fee (FEE_AT_CHARGE) and a stored one, is never
 *  cancelled: the rows' mark is corrected to what the charge took
 *  ('invoice', on the lead and every follower naming `piId`), so no row says
 *  "fee taken at the charge" over a charge that took none, and a refund of it
 *  never asks Stripe to return a fee that does not exist. Logged at error
 *  level. The write is guarded (only rows still marked), so two settlers at
 *  once end on the same mark. Any other status, or rows and charge that
 *  agree, change nothing. True when the mark was corrected; a failed write
 *  throws (the caller's settle fails and is retried). */
export async function correctFeeMark(
  store: PurchaseStore,
  args: { leadId: string; piId: string; rows: readonly FeeRow[]; pi: Record<string, unknown> },
): Promise<boolean> {
  if (args.pi.status !== "succeeded" && args.pi.status !== "processing") return false;
  if (intentFollowsRows(args.rows, args.pi)) return false;
  console.error("[purchase-pi] fee_mark_corrected", JSON.stringify({ purchase_id: args.leadId, payment_intent: args.piId, status: args.pi.status }));
  if (!store.unmarkFee) throw new Error("fee_unmark_unavailable");
  await store.unmarkFee(args.leadId, args.piId);
  return true;
}

/** Whether the PaymentIntent in hand carries Mesita's fee: then no row can
 *  disagree with it (a mark is written before the create), and the settle
 *  needs no row read for the fee check. Pure. */
function intentCarriesFee(pi: Record<string, unknown>): boolean {
  return typeof pi.application_fee_amount === "number" && pi.application_fee_amount > 0;
}

type PurchasePiOutcome = "credited" | "already_paid" | "pending" | "expired" | "mismatch";

/** Settles one purchase paid inside the app by reading its PaymentIntent on
 *  the connected account. succeeded → credit; canceled → release; still in
 *  flight → pending for the purchase's own pay window (MESITA-5659,
 *  purchasePayWindowMs), then cancel it FIRST and release only when Stripe
 *  answers canceled (a PI that succeeded meanwhile is credited, never
 *  failed). Replay-safe: the credit RPC writes once. */
export async function settlePurchaseByPaymentIntent(
  store: PurchaseStore,
  stripe: StripeCall,
  purchase: {
    id: string;
    stripe_account_id: string;
    stripe_payment_intent_id: string;
    created_at: string;
    available_at: string | null;
    /** MESITA-5145: the bonus's own time; null = never before now + 3 hours. */
    bonus_available_at: string | null;
    /** MESITA-3841: when known; otherwise read on a purchase_id that is not this row's. */
    basket_lead_id?: string | null;
    /** MESITA-4384: when known; otherwise read when the PI succeeded. */
    pay_source?: string | null;
    /** MESITA-5659: when known; otherwise read once the purchase is older
     *  than the shortest window, so no caller can settle by a wrong clock. */
    pay_window_minutes?: number | null;
    /** MESITA-5888: the row's fee columns when known; otherwise read when
     *  the PaymentIntent took money without a fee (correctFeeMark). */
    application_fee_cents?: number | null;
    fee_collected?: string | null;
  },
  nowMs: number,
  opts?: { signal?: AbortSignal },
): Promise<PurchasePiOutcome> {
  const piId = purchase.stripe_payment_intent_id;
  const account = purchase.stripe_account_id;
  const path = `payment_intents/${encodeURIComponent(piId)}`;
  const pi = await stripe("GET", path, undefined, { stripeAccount: account, signal: opts?.signal });
  const meta = (pi.metadata ?? {}) as Record<string, unknown>;
  if (typeof meta.purchase_id === "string" && meta.purchase_id !== purchase.id) {
    // A basket's follower (MESITA-3841): its PI names the lead.
    const lead = purchase.basket_lead_id !== undefined ? purchase.basket_lead_id : (await store.read(purchase.id))?.basket_lead_id ?? null;
    if (lead !== meta.purchase_id) {
      console.error("[purchase-pi] pi_mismatch", JSON.stringify({ purchase_id: purchase.id, payment_intent: piId }));
      return "mismatch";
    }
  }
  const lead = typeof meta.purchase_id === "string" ? meta.purchase_id : purchase.id;
  /** MESITA-5888: the fee check, before anything is credited. */
  const feeGate = async (intent: Record<string, unknown>): Promise<void> => {
    if (intent.status !== "succeeded" && intent.status !== "processing") return;
    if (intentCarriesFee(intent)) return;
    const row: FeeRow | null = purchase.fee_collected !== undefined
      ? { fee_collected: purchase.fee_collected, application_fee_cents: purchase.application_fee_cents ?? null }
      : await store.read(purchase.id);
    if (!row) throw new Error(`purchase_read: ${purchase.id} is gone`);
    await correctFeeMark(store, { leadId: lead, piId, rows: [row], pi: intent });
  };
  const decide = async (status: unknown, intent: Record<string, unknown>): Promise<PurchasePiOutcome | null> => {
    await feeGate(intent);
    if (status === "succeeded") {
      const outcome = await store.credit(purchase.id, piId, purchase.available_at, purchase.bonus_available_at);
      // MESITA-4384: an express purchase learns its wallet here too (the
      // receiver may settle before the guest's own re-call).
      const source = purchase.pay_source !== undefined ? purchase.pay_source : (await store.read(purchase.id))?.pay_source ?? "card";
      if (source === "express") {
        await recordPayWith(store, stripe, { leadId: lead, account, pi: intent, signal: opts?.signal });
      }
      return outcome;
    }
    if (status === "canceled") {
      await store.release(purchase.id, "pi_canceled");
      return "expired";
    }
    return null;
  };
  const first = await decide(pi.status, pi);
  if (first) return first;
  const ageMs = nowMs - Date.parse(purchase.created_at);
  if (pi.status === "processing" || ageMs < PURCHASE_PAY_WINDOW_MIN_MS) return "pending";
  // MESITA-5659: the window the purchase opened with, from its row. A row
  // that cannot be read is not cancelled this time: pending, read again.
  let minutes = purchase.pay_window_minutes;
  if (minutes === undefined) {
    const stored = await store.read(purchase.id);
    if (!stored) return "pending";
    minutes = stored.pay_window_minutes ?? null;
  }
  if (ageMs < purchasePayWindowMs(minutes)) return "pending";

  let after: Record<string, unknown>;
  try {
    after = await stripe("POST", `${path}/cancel`, { cancellation_reason: "abandoned" }, {
      stripeAccount: account,
      idempotencyKey: `vouchercard-cancel:${purchase.id}:${piId}`,
      signal: opts?.signal,
    });
  } catch (err) {
    // The PI moved under us (it succeeded or is processing): read it again.
    if (!(err instanceof StripeError) || err.httpStatus !== 400) throw err;
    after = await stripe("GET", path, undefined, { stripeAccount: account, signal: opts?.signal });
  }
  return (await decide(after.status, after)) ?? "pending";
}

// ── A basket's shared charge (MESITA-3841) ─────────────────────────────────

/** The rows one PaymentIntent pays, in the ONE order every refund path
 *  spreads over: created_at, then id (the lead is written first). A single
 *  purchase is one row. */
export async function purchasesByPaymentIntent<T extends { id: string; amount_cents: number }>(
  admin: SupabaseClient,
  pi: string,
  columns = "id, amount_cents",
): Promise<T[]> {
  const { data, error } = await admin.from("wallet_purchases").select(columns).eq("stripe_payment_intent_id", pi)
    .order("created_at", { ascending: true }).order("id", { ascending: true });
  if (error) throw new Error(`purchases_read: ${error.message}`);
  return Array.isArray(data) ? (data as unknown as T[]) : [];
}

/** Stripe's cumulative amount gone from a shared charge, as each row's
 *  cumulative share: in order, row i takes min(its amount, what is left).
 *  Pure, and a function of `goneCents` alone, so the receiver and a refund
 *  door that land in either order agree (the refund RPC only moves up). */
export function spreadGone(rows: Array<{ id: string; amount_cents: number }>, goneCents: number): Array<{ id: string; cents: number }> {
  let left = Math.max(0, goneCents);
  return rows.map((r) => {
    const cents = Math.min(r.amount_cents, left);
    left -= cents;
    return { id: r.id, cents };
  });
}
