// The settle cron's tick (MESITA-3305, W2b): the bounded backstop behind the
// Connect receiver. Every 5 minutes cron-wallet-settle runs ONE
// tick of this: a batch of rows still open (wallet_settle_batch hands them
// out oldest first, `for update skip locked`, settle_tries bumped), each
// read on its connected account and settled through the same RPCs the
// receiver and the wallet read use.
//
// Bounds, from app_config.money_config with these defaults (rule 9):
//   settle_rows          50 per kind per tick
//   settle_concurrency   5 rows in flight
//   settle_deadline_ms   45 000: no row starts past it
//   settle_give_up_ticks 48 (4 hours): then needs_review with the last
//                        Stripe code; a Stripe 404 gives up at once
//   a bid's purchase (voucher `bid`) unpaid 2 minutes after it opened is
//     an Accept that never finished (MESITA-6765): its PaymentIntent is
//     cancelled first and the row released `bid_place:accept_timeout` only
//     when Stripe answers canceled (the bid goes back to live); succeeded
//     credits as always; processing waits, and is never given up while
//     Stripe still says processing; a card error is the only `failed`
//   an `opening` row older than 10 minutes is failed `no_session`: its
//     start never finished (a voucher purchase opens no Checkout,
//     MESITA-7962: its start ends by naming a PaymentIntent)
//   a payment with a PaymentIntent and no session (an in-app card part,
//     MESITA-3568) is read by its PI: succeeded settles; unfinished after
//     10 minutes is cancelled first, released only when Stripe says
//     canceled; a voucher purchase, always a PaymentIntent and never a
//     session (MESITA-7962), the same past its own pay window (MESITA-5659);
//     one naming a session is only logged `[wallet] checkout_session_row`
//     and stays pending until the give-up
//   a stored expires_at in the past that Stripe reports expired: settled
//     once (released) and not re-read
//   wallet_expire_outside expires the held cash-bill rows (outside bills;
//     MESITA-5457: called directly; place_charges_sweep only wrapped it)
//   an unpaid `needs_review` purchase (MESITA-6776: the give-up above, a
//     PaymentIntent, nothing uncovered, opened in the last 7 days) is read
//     again on its PaymentIntent, up to settle_rows a tick, newest first:
//     canceled closes it `failed` (nothing was charged); requires_payment_method
//     is cancelled first and closed only when Stripe answers canceled;
//     succeeded is credited (settlePurchaseByPaymentIntent); anything else,
//     or a PaymentIntent Stripe does not know, stays for staff
//   a Quick Checkout purchase (MESITA-8110) is the one voucher that names a
//     Checkout session: settleQuick reads it before the give-up. A second
//     pass looks again at its unpaid needs_review rows (7 days) and at the
//     ones that ended unpaid in the last day, so a late payment is never
//     lost. Then the emails with its link that are due go out, in their own
//     try: an email that fails never stops the settling
//   each tick logs the needs_review count with console.error
//   Pending credit that turned Available writes one Me › Notifications row
//     per guest, place and ready time (wallet_notify_ready_credit_rows,
//     MESITA-3293) and pushes it, switch bonus_credited (MESITA-5757),
//     best-effort: a failure is logged, never fails the tick
//   it ends no visit ticket: the bill sweep has its own one-minute job
//     (sweep-cron.ts, cron-bills-sweep, MESITA-5720)

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { cancelReleasedHolds, settlePayment } from "./settle-payment.ts";
import { failStaleOpeningPurchase, failUnpaidReviewPurchase } from "../wallet/purchases.ts";
import { availableAtFor, type OpenPurchase, settlePurchase } from "../wallet/wallet.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { errorMessage } from "../core/errors.ts";
import { BID_ACCEPT_TIMEOUT_MS, timeOutBidAccept } from "../wallet/bid-charge.ts";
import { purchaseStore, settlePurchaseByPaymentIntent } from "../wallet/purchase-pi.ts";
import { type ReadyRow, sendBonusReadyPushes } from "../wallet/credit-push.ts";
import { QUICK, settleQuick } from "../wallet/quick-settle.ts";
import { type LinkEmailDeps, sendVoucherLinkEmails } from "../wallet/voucher-link-email.ts";

type SettleConfig = {
  settle_rows: number;
  settle_concurrency: number;
  settle_deadline_ms: number;
  settle_give_up_ticks: number;
};

export const SETTLE_DEFAULTS: SettleConfig = {
  settle_rows: 50,
  settle_concurrency: 5,
  settle_deadline_ms: 45_000,
  settle_give_up_ticks: 48,
};

/** An `opening` row this old never got its Checkout or its PaymentIntent
 *  (a voucher purchase has only a PaymentIntent, MESITA-7962): the start
 *  died between the hold and Stripe's answer. */
export const OPENING_STALE_MS = 10 * 60_000;

/** MESITA-6776: how far back an unpaid `needs_review` purchase is read again
 *  each tick. Older ones stay on Admin › Offers › Money issues for staff. */
export const REVIEW_LOOKBACK_MS = 7 * 24 * 60 * 60_000;

/** MESITA-8110: how far back a Quick Checkout purchase that ended unpaid is
 *  read again, and the most emails one tick sends. */
export const QUICK_LOOKBACK_MS = 24 * 60 * 60_000;
const EMAILS_PER_TICK = 20;

/** The bounds, from the money section's blob; a missing or bad key reads as
 *  its default, never as zero. */
export function settleConfigFrom(raw: unknown): SettleConfig {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = (k: keyof SettleConfig) => {
    const v = o[k];
    return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : SETTLE_DEFAULTS[k];
  };
  return {
    settle_rows: pick("settle_rows"),
    settle_concurrency: pick("settle_concurrency"),
    settle_deadline_ms: pick("settle_deadline_ms"),
    settle_give_up_ticks: pick("settle_give_up_ticks"),
  };
}

export type BatchRow = {
  kind: "purchase" | "payment";
  id: string;
  consumer_id: string | null;
  place_id: string;
  stripe_checkout_session_id: string | null;
  stripe_account_id: string | null;
  created_at: string;
  expires_at: string | null;
  /** After this tick's bump. */
  settle_tries: number;
  status: string;
  voucher: string | null;
  livemode: boolean;
};

export type RowOutcome =
  | "paid"
  | "credited"
  | "already_paid"
  | "pending"
  | "expired"
  | "mismatch"
  | "late_completion"
  | "failed_stale"
  /** MESITA-6765: a bid's Accept that never finished, released place-side. */
  | "bid_released"
  | "needs_review"
  | "skipped_deadline"
  | "error";

/** MESITA-6776: what became of an unpaid `needs_review` purchase this tick. */
type ReviewOutcome = "credited" | "already_paid" | "failed" | "kept" | "error";

/** An unpaid `needs_review` purchase as the review pass reads it. */
export type ReviewRow = {
  id: string;
  stripe_account_id: string | null;
  stripe_payment_intent_id: string;
  basket_lead_id: string | null;
  created_at: string;
  voucher: string | null;
};

type TickReport = {
  rows: number;
  outcomes: Record<RowOutcome, number>;
  /** MESITA-6776: the unpaid needs_review purchases read again this tick. */
  review: Record<ReviewOutcome, number>;
  needs_review_total: number;
  outside_expired: number;
  /** credit_ready notifications written this tick (MESITA-3293). */
  credit_ready_notified: number;
  /** MESITA-8110: Quick Checkout purchases the second look credited, and the
   *  emails with a voucher's link. */
  quick_settled: number;
  emails_sent: number;
  emails_failed: number;
  ms: number;
};

type TickDeps = {
  admin: SupabaseClient;
  stripe: StripeCall;
  livemode: boolean;
  now: () => number;
  /** The email sender's seams, for the tests. */
  email?: LinkEmailDeps;
};

/** One row's fate. Exported for the tests; the tick runs it under the
 *  concurrency and the deadline. */
export async function settleRow(deps: TickDeps, cfg: SettleConfig, row: BatchRow): Promise<RowOutcome> {
  const { admin, stripe } = deps;
  const nowMs = deps.now();
  // A row from the other universe cannot be read with this key.
  if (row.livemode !== deps.livemode) return "pending";

  // MESITA-6765: a bid's purchase past its 2 minutes, before the 10-minute
  // opening rule and the give-up: cancel first, release only on canceled.
  const bidTimedOut = row.kind === "purchase" && row.voucher === "bid" &&
    nowMs - Date.parse(row.created_at) > BID_ACCEPT_TIMEOUT_MS;
  if (bidTimedOut) {
    try {
      switch (await timeOutBidAccept(purchaseStore(admin), stripe, row.id)) {
        case "released":
          return "bid_released";
        case "declined":
          return "expired";
        case "pending":
          return "pending";
        case "settle":
          break;
      }
    } catch (err) {
      // Stripe does not know the PaymentIntent: it can never succeed.
      if (err instanceof StripeError && err.httpStatus === 404) {
        await giveUp(admin, row, err.code || "resource_missing");
        return "needs_review";
      }
      throw err;
    }
  }

  if (row.status === "opening" && nowMs - Date.parse(row.created_at) > OPENING_STALE_MS) {
    if (row.kind === "payment") {
      const { error } = await admin.rpc("wallet_release_payment", { p_payment_id: row.id, p_status: "failed", p_error: "no_session" });
      if (error) throw new Error(`wallet_release_payment: ${error.message}`);
    } else {
      const { error } = await failStaleOpeningPurchase(admin, row.id, new Date(nowMs).toISOString());
      if (error) throw new Error(`purchase_fail: ${error.message}`);
    }
    return "failed_stale";
  }

  // MESITA-8110: a Quick Checkout purchase is read before it is given up on.
  const quick = await settleQuickRow(deps, cfg, row);
  if (quick) return quick;

  // A timed-out bid row reaches here only when Stripe said succeeded: it is
  // credited, never given up.
  if (!bidTimedOut && row.settle_tries > cfg.settle_give_up_ticks) {
    await giveUp(admin, row, "give_up");
    return "needs_review";
  }

  try {
    if (row.kind === "payment") {
      // A payment with no Checkout session may be an in-app card part
      // (MESITA-3568): the batch does not carry its PaymentIntent, one read
      // does.
      let pi: string | null = null;
      if (!row.stripe_checkout_session_id) {
        const { data, error } = await admin.from("wallet_payments").select("stripe_payment_intent_id").eq("id", row.id).maybeSingle();
        if (error) throw new Error(`payment_pi_read: ${error.message}`);
        pi = (data as { stripe_payment_intent_id: string | null } | null)?.stripe_payment_intent_id ?? null;
      }
      return await settlePayment(admin, stripe, {
        id: row.id,
        stripe_checkout_session_id: row.stripe_checkout_session_id,
        stripe_account_id: row.stripe_account_id,
        created_at: row.created_at,
        expires_at: row.expires_at,
        stripe_payment_intent_id: pi,
      }, nowMs);
    }
    // A voucher purchase is paid by a PaymentIntent and names no Checkout
    // session (MESITA-7962): one read gives its PaymentIntent. A row that
    // does name a session is not read at Stripe: settlePurchase logs
    // `[wallet] checkout_session_row` and it stays pending until the give-up.
    let purchasePi: string | null = null;
    if (!row.stripe_checkout_session_id) {
      const { data, error } = await admin.from("wallet_purchases").select("stripe_payment_intent_id").eq("id", row.id).maybeSingle();
      if (error) throw new Error(`purchase_pi_read: ${error.message}`);
      purchasePi = (data as { stripe_payment_intent_id: string | null } | null)?.stripe_payment_intent_id ?? null;
    }
    const purchase: OpenPurchase = {
      id: row.id,
      stripe_checkout_session_id: row.stripe_checkout_session_id,
      stripe_account_id: row.stripe_account_id ?? "",
      created_at: row.created_at,
      voucher: row.voucher,
      available_at: availableAtFor(row.voucher, nowMs, "paid"),
      bonus_available_at: availableAtFor(row.voucher, nowMs, "bonus"),
      stripe_payment_intent_id: purchasePi,
    };
    return await settlePurchase(admin, stripe, purchase, nowMs);
  } catch (err) {
    // Stripe does not know the payment's session, or the PaymentIntent:
    // nothing will ever settle it.
    if (err instanceof StripeError && err.httpStatus === 404) {
      await giveUp(admin, row, err.code || "resource_missing");
      return "needs_review";
    }
    throw err;
  }
}

/** A purchase that names a Checkout session, settled by its one settle step
 *  (MESITA-8110). Null when it is not a Quick one, or is still unpaid
 *  once its tries ran out: the rules below take it from there. */
async function settleQuickRow(deps: TickDeps, cfg: SettleConfig, row: BatchRow): Promise<RowOutcome | null> {
  if (row.kind !== "purchase" || !row.stripe_checkout_session_id) return null;
  try {
    const outcome = await settleQuick(deps, row.id);
    if (outcome === "not_quick") return null;
    if (outcome === "waiting" || outcome === "ignored") return row.settle_tries > cfg.settle_give_up_ticks ? null : "pending";
    return outcome;
  } catch (err) {
    // Stripe does not know the session: nothing will ever pay it.
    if (err instanceof StripeError && err.httpStatus === 404) {
      await giveUp(deps.admin, row, err.code || "resource_missing");
      return "needs_review";
    }
    throw err;
  }
}

/** MESITA-8110: the second look at Quick Checkout purchases the batch no
 *  longer hands out. Answers how many it credited. */
async function runQuickPass(deps: TickDeps, cfg: SettleConfig, started: number): Promise<number> {
  const since = (ms: number) => new Date(deps.now() - ms).toISOString();
  const unpaid = (statuses: string[], ms: number) =>
    deps.admin.from("wallet_purchases").select("id")
      .eq("paid_by", QUICK).in("status", statuses).is("paid_at", null).eq("livemode", deps.livemode)
      .not("stripe_checkout_session_id", "is", null).gte("created_at", since(ms))
      .order("created_at", { ascending: false }).limit(cfg.settle_rows);
  const reads = await Promise.all([unpaid(["needs_review"], REVIEW_LOOKBACK_MS), unpaid(["failed", "expired"], QUICK_LOOKBACK_MS)]);
  let credited = 0;
  for (const { data, error } of reads) {
    if (error) console.error("[settle-cron] quick read", error.message);
    for (const { id } of (Array.isArray(data) ? data : []) as Array<{ id: string }>) {
      if (deps.now() - started > cfg.settle_deadline_ms) return credited;
      try {
        if (await settleQuick(deps, id) === "credited") credited++;
      } catch (err) {
        console.error("[settle-cron] quick row", JSON.stringify({ id, error: errorMessage(err) }));
      }
    }
  }
  return credited;
}

async function giveUp(admin: SupabaseClient, row: BatchRow, error: string): Promise<void> {
  const { error: err } = await admin.rpc("wallet_give_up", { p_kind: row.kind, p_row_id: row.id, p_error: error });
  if (err) throw new Error(`wallet_give_up: ${err.message}`);
}

/** MESITA-6776: one unpaid `needs_review` purchase read again on its
 *  PaymentIntent. Nothing was charged on `canceled`, so the row is closed
 *  `failed`; `requires_payment_method` (the card was refused and nobody
 *  retried) is cancelled FIRST and closed only when Stripe answers canceled,
 *  so a PaymentIntent that could still succeed is never closed; `succeeded`
 *  is credited by the one PaymentIntent settler (fee check, express wallet,
 *  the credit RPC that takes an unpaid needs_review row). Anything else
 *  (processing, a bank check, a PaymentIntent Stripe does not know) is kept
 *  for staff. Exported for the tests. */
export async function settleReviewRow(deps: TickDeps, row: ReviewRow): Promise<ReviewOutcome> {
  const { admin, stripe } = deps;
  if (!row.stripe_account_id) return "kept";
  const account = row.stripe_account_id;
  const piId = row.stripe_payment_intent_id;
  const path = `payment_intents/${encodeURIComponent(piId)}`;
  let pi: Record<string, unknown>;
  try {
    pi = await stripe("GET", path, undefined, { stripeAccount: account });
  } catch (err) {
    if (err instanceof StripeError && err.httpStatus === 404) return "kept";
    throw err;
  }
  const meta = (pi.metadata ?? {}) as Record<string, unknown>;
  if (typeof meta.purchase_id === "string" && meta.purchase_id !== row.id && meta.purchase_id !== row.basket_lead_id) {
    console.error("[settle-cron] review_pi_mismatch", JSON.stringify({ purchase_id: row.id, payment_intent: piId }));
    return "kept";
  }
  const close = async (): Promise<ReviewOutcome> => {
    const { data, error } = await failUnpaidReviewPurchase(admin, row.id, piId, "pi_canceled");
    if (error) throw new Error(`purchase_review_fail: ${error.message}`);
    return Array.isArray(data) && data.length > 0 ? "failed" : "kept";
  };
  const credit = async (): Promise<ReviewOutcome> => {
    const nowMs = deps.now();
    const out = await settlePurchaseByPaymentIntent(purchaseStore(admin), stripe, {
      id: row.id,
      stripe_account_id: account,
      stripe_payment_intent_id: piId,
      created_at: row.created_at,
      available_at: availableAtFor(row.voucher, nowMs, "paid"),
      bonus_available_at: availableAtFor(row.voucher, nowMs, "bonus"),
      basket_lead_id: row.basket_lead_id,
    }, nowMs);
    return out === "credited" || out === "already_paid" ? out : "kept";
  };
  if (pi.status === "succeeded") return await credit();
  if (pi.status === "canceled") return await close();
  if (pi.status !== "requires_payment_method") return "kept";

  let after: Record<string, unknown>;
  try {
    after = await stripe("POST", `${path}/cancel`, { cancellation_reason: "abandoned" }, {
      stripeAccount: account,
      idempotencyKey: `voucher-review-cancel:${row.id}:${piId}`,
    });
  } catch (err) {
    // The PaymentIntent moved under us (a late confirm): read it again.
    if (!(err instanceof StripeError) || err.httpStatus !== 400) throw err;
    after = await stripe("GET", path, undefined, { stripeAccount: account });
  }
  if (after.status === "canceled") return await close();
  if (after.status === "succeeded") return await credit();
  return "kept";
}

/** MESITA-6776: the review pass of one tick. The batch never hands out a
 *  `needs_review` row, so they are read here: this key's universe, unpaid,
 *  nothing uncovered, a PaymentIntent and no Checkout, opened in the last
 *  REVIEW_LOOKBACK_MS, newest first, at most settle_rows, none started past
 *  the tick's deadline. A failed read is logged and ends the pass. */
async function runReviewPass(deps: TickDeps, cfg: SettleConfig, started: number): Promise<Record<ReviewOutcome, number>> {
  const out: Record<ReviewOutcome, number> = { credited: 0, already_paid: 0, failed: 0, kept: 0, error: 0 };
  const since = new Date(deps.now() - REVIEW_LOOKBACK_MS).toISOString();
  const { data, error } = await deps.admin.from("wallet_purchases")
    .select("id, stripe_account_id, stripe_payment_intent_id, basket_lead_id, created_at, voucher")
    .eq("status", "needs_review").is("paid_at", null).eq("uncovered_cents", 0).eq("livemode", deps.livemode)
    .is("stripe_checkout_session_id", null).not("stripe_payment_intent_id", "is", null)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(cfg.settle_rows);
  if (error) {
    console.error("[settle-cron] review read", error.message);
    return out;
  }
  for (const row of (Array.isArray(data) ? data : []) as ReviewRow[]) {
    if (deps.now() - started > cfg.settle_deadline_ms) break;
    try {
      out[await settleReviewRow(deps, row)]++;
    } catch (err) {
      out.error++;
      console.error("[settle-cron] review row", JSON.stringify({ id: row.id, error: errorMessage(err) }));
    }
  }
  return out;
}

/** The tick: one batch, `concurrency` rows in flight, nothing started past
 *  the deadline; a row that throws counts as `error` and stays open for the
 *  next tick (its settle_tries already counted this one). */
export async function runSettleTick(deps: TickDeps, cfg: SettleConfig): Promise<TickReport> {
  const started = deps.now();
  const outcomes = Object.fromEntries(
    (["paid", "credited", "already_paid", "pending", "expired", "mismatch", "late_completion", "failed_stale", "bid_released", "needs_review", "skipped_deadline", "error"] as RowOutcome[])
      .map((k) => [k, 0]),
  ) as Record<RowOutcome, number>;

  const { data, error } = await deps.admin.rpc("wallet_settle_batch", { p_limit: cfg.settle_rows });
  if (error) throw new Error(`wallet_settle_batch: ${error.message}`);
  const rows = (data ?? []) as BatchRow[];

  let next = 0;
  const worker = async () => {
    while (next < rows.length) {
      const row = rows[next++];
      if (deps.now() - started > cfg.settle_deadline_ms) {
        outcomes.skipped_deadline++;
        continue;
      }
      try {
        outcomes[await settleRow(deps, cfg, row)]++;
      } catch (err) {
        outcomes.error++;
        console.error("[settle-cron] row", JSON.stringify({ kind: row.kind, id: row.id, error: errorMessage(err) }));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(cfg.settle_concurrency, rows.length || 1)) }, worker));

  const review = await runReviewPass(deps, cfg, started);
  const quickSettled = await runQuickPass(deps, cfg, started);
  const emails = await sendVoucherLinkEmails(deps.admin, { limit: EMAILS_PER_TICK }, deps.email).catch((err) => {
    console.error("[settle-cron] voucher emails", errorMessage(err));
    return { sent: 0, failed: 0 };
  });

  let expired = 0;
  const sweep = await deps.admin.rpc("wallet_expire_outside");
  if (sweep.error) console.error("[settle-cron] wallet_expire_outside", sweep.error.message);
  else expired = Number(sweep.data ?? 0);

  // MESITA-3856: the Stripe hold of every card whose payment ended lets go.
  try {
    const holds = await cancelReleasedHolds(deps.admin, deps.stripe);
    if (holds > 0) console.log("[settle-cron] holds_cancelled", JSON.stringify({ count: holds }));
  } catch (err) {
    console.error("[settle-cron] holds_cancel", errorMessage(err));
  }

  // Pending credit that turned Available since the last ticks (the bonus):
  // one notification per guest, place and ready time, never twice (the
  // function's unique key). Only this key's universe. Each row written is
  // pushed through the one sender, behind its switch (MESITA-5757).
  let notified = 0;
  const ready = await deps.admin.rpc("wallet_notify_ready_credit_rows", { p_livemode: deps.livemode });
  if (ready.error) console.error("[settle-cron] wallet_notify_ready_credit_rows", ready.error.message);
  else if (Array.isArray(ready.data)) {
    notified = ready.data.length;
    await sendBonusReadyPushes(deps.admin, ready.data as ReadyRow[]);
  }

  // This key's universe only, and a failed count is reported, never read as 0.
  const [p, y] = await Promise.all([
    deps.admin.from("wallet_purchases").select("id", { count: "exact", head: true }).eq("status", "needs_review").eq("livemode", deps.livemode),
    deps.admin.from("wallet_payments").select("id", { count: "exact", head: true }).eq("status", "needs_review").eq("livemode", deps.livemode),
  ]);
  if (p.error) console.error("[settle-cron] needs_review count wallet_purchases", p.error.message);
  if (y.error) console.error("[settle-cron] needs_review count wallet_payments", y.error.message);
  const needsReview = (p.count ?? 0) + (y.count ?? 0);
  if (needsReview > 0) console.error("[settle-cron] needs_review", JSON.stringify({ count: needsReview }));

  return { rows: rows.length, outcomes, review, needs_review_total: needsReview, outside_expired: expired, credit_ready_notified: notified, quick_settled: quickSettled, emails_sent: emails.sent, emails_failed: emails.failed, ms: deps.now() - started };
}
