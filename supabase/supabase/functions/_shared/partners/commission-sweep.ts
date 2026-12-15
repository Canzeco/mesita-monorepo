// The partner's commission, the cron's sweep (MESITA-7034, split from
// commission.ts): cron-partner-transfers-sync's syncPartnerCommissions. Every
// write of a row is commission.ts's.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import { errorMessage } from "../core/errors.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import type { PartnerPurchaseKind } from "./admin.ts";
import {
  COMMISSION_COLUMNS,
  type CommissionPurchase,
  type CommissionRow,
  fromPlaceCreate,
  fromRefillPurchase,
  logEvent,
  type PurchaseStage,
  purchaseStage,
} from "./commission-rules.ts";
import { finishTakeBack, recordCommission, sendCommission } from "./commission.ts";

const REFILL_TABLE = "premier_refill_purchases";
const REFILL_COLUMNS = "id, partner_code, livemode, stripe_payment_intent_id, status";
const PLACE_TABLE = "place_creation_payments";
const PLACE_COLUMNS = "id, partner_code, livemode, payment_intent_id, stripe_charge_id, status, plan_status";

// ── The sweep (cron-partner-transfers-sync) ────────────────────────────────

/** How far back the sweep looks for a purchase whose commission a settle
 *  path missed. */
const BACKFILL_DAYS = 30;

type SyncCounts = { recorded: number; transferred: number; voided: number; waiting: number; failed: number };

/** The purchase a commission row is for, read now; null when it is gone. */
async function readPurchase(admin: SupabaseClient, kind: PartnerPurchaseKind, id: string): Promise<CommissionPurchase | null> {
  if (kind === "premier") {
    const { data, error } = await admin.from(REFILL_TABLE).select(REFILL_COLUMNS).eq("id", id).maybeSingle();
    if (error) throw new Error(`${REFILL_TABLE} read: ${error.message}`);
    return data ? fromRefillPurchase(data as Parameters<typeof fromRefillPurchase>[0]) : null;
  }
  const { data, error } = await admin.from(PLACE_TABLE).select(PLACE_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`${PLACE_TABLE} read: ${error.message}`);
  return data ? fromPlaceCreate(data as Parameters<typeof fromPlaceCreate>[0]) : null;
}

/** Purchases of the last BACKFILL_DAYS with a code (newest first, so a
 *  purchase a settle path just missed is read first), in a state that owes a
 *  commission row, that have none. The filter runs in SQL before the limit
 *  (partner_commissions_missing, MESITA-5935), so purchases that already
 *  have their row never crowd out one that does not. */
type MissingPurchase = {
  kind: PartnerPurchaseKind;
  id: string;
  partner_code: string | null;
  livemode: boolean;
  payment_intent_id: string | null;
  charge_id: string | null;
  status: string;
  plan_status: string | null;
};

async function missingCommissions(admin: SupabaseClient, livemode: boolean, limit: number, nowMs: number): Promise<CommissionPurchase[]> {
  const since = new Date(nowMs - BACKFILL_DAYS * 86_400_000).toISOString();
  const { data, error } = await admin.rpc("partner_commissions_missing", { p_livemode: livemode, p_since: since, p_limit: limit });
  if (error) throw new Error(`partner_commissions_missing: ${error.message}`);
  return ((data ?? []) as MissingPurchase[]).map((m) => ({
    kind: m.kind,
    id: m.id,
    partner_code: m.partner_code,
    livemode: m.livemode,
    payment_intent_id: m.payment_intent_id,
    charge_id: m.charge_id,
    status: m.status,
    plan_status: m.plan_status,
  }));
}

/** cron-partner-transfers-sync's work in this Stripe mode: (1) records the
 *  commission of every recent coded purchase a settle path missed, (2)
 *  steps every pending row (transfer, void or wait) against its purchase as
 *  it stands now, (3) finishes a take-back left unsettled (MESITA-5786).
 *  With genesis_partners off, (1) and (2) are skipped (nothing is recorded
 *  and no transfer is made; the answer says flag_off) but (3) still runs: a
 *  transfer made is money either way (MESITA-5935). Each failure is logged
 *  and counted; one row never stops the others. (3) runs first, and the run
 *  starts no new row once its time budget is spent (MESITA-5950: answer
 *  `stopped: "time_budget"`); what is left is read again by the next run. */
export async function syncPartnerCommissions(
  admin: SupabaseClient,
  stripe: StripeCall,
  opts: SweepOpts,
): Promise<SweepCounts> {
  const counts: SweepCounts = {
    recorded: 0,
    transferred: 0,
    voided: 0,
    waiting: 0,
    failed: 0,
    taken_back: 0,
  };
  const clock = opts.clock ?? Date.now;
  const deadline = clock() + (opts.budgetMs ?? SWEEP_BUDGET_MS);
  const out = (): boolean => {
    if (clock() < deadline) return false;
    counts.stopped = "time_budget";
    return true;
  };
  // Money that already left first (MESITA-5950): a take-back is never
  // starved by a long backlog of rows still to transfer.
  await sweepTakeBacks(admin, stripe, opts, counts, out);
  if (await flagOn(admin, "genesis_partners")) {
    if (!out()) await sweepOwed(admin, stripe, opts, counts, out);
  } else counts.skipped = "flag_off";
  if (counts.stopped) logEvent("sweep_stopped", { why: counts.stopped, budget_ms: opts.budgetMs ?? SWEEP_BUDGET_MS, ...counts });
  return counts;
}

/** How long one sweep run may start new rows (MESITA-5950). pg_cron's
 *  request gives up at 50 s and the Edge Function's own wall clock is far
 *  above; a run stops starting rows at 40 s, so the one in flight finishes
 *  inside both and the next tick (5 minutes) continues where it stopped:
 *  every row left is still pending or still open, read again then. */
export const SWEEP_BUDGET_MS = 40_000;

type SweepOpts = {
  livemode: boolean;
  limit: number;
  /** The backfill window's now (a fixed time in tests). */
  nowMs?: number;
  /** The wall clock the budget is read on (Date.now; a fake in tests). */
  clock?: () => number;
  /** SWEEP_BUDGET_MS unless given. */
  budgetMs?: number;
};

export type SweepCounts = SyncCounts & {
  skipped?: "flag_off";
  taken_back: number;
  /** Set when the run stopped at its time budget with rows left. */
  stopped?: "time_budget";
};

/** Steps (1) and (2) of the sweep, behind the flag. `out()` is read before
 *  each row: true once the run's time budget is spent, and the rest waits
 *  for the next run. */
async function sweepOwed(
  admin: SupabaseClient,
  stripe: StripeCall,
  opts: SweepOpts,
  counts: SyncCounts,
  out: () => boolean,
): Promise<void> {
  const tally = (before: string | null, after: CommissionRow | null) => {
    if (!after) return;
    if (before === null) counts.recorded++;
    if (after.status === "transferred" && before !== "transferred") counts.transferred++;
    else if (after.status === "void" && before !== "void") counts.voided++;
    else if (after.status === "pending") counts.waiting++;
  };

  // 1. Purchases whose commission a settle path missed.
  let missing: CommissionPurchase[] = [];
  try {
    missing = await missingCommissions(admin, opts.livemode, opts.limit, opts.nowMs ?? Date.now());
  } catch (err) {
    counts.failed++;
    logEvent("sweep_read_failed", { step: "missing", error: errorMessage(err) }, "error");
  }
  const stepped = new Set<string>();
  for (const p of missing) {
    if (out()) return;
    try {
      const stage = purchaseStage(p.kind, p.status, p.plan_status);
      const row = await recordCommission(admin, stripe, p);
      if (!row) continue;
      stepped.add(row.id);
      tally(null, await sendCommission(admin, stripe, row, stage));
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { purchase_kind: p.kind, purchase_id: p.id, error: errorMessage(err) }, "error");
    }
  }

  // 2. Every pending row, against its purchase now, oldest first. Rows that
  // wait (a partner not ready) stay pending, so the read pages on past them
  // (MESITA-5935): a newer row is never left behind a page of waiting ones.
  // Two passes: first only the rows of partners whose payouts are ready, then
  // every row (a refund still voids a waiting partner's row). Any guest can
  // make a code before Stripe (MESITA-6280), so waiting rows can outnumber
  // PENDING_PAGES pages; the first pass keeps them from starving a partner
  // who can be paid. The ready filter embeds through the code: the row's only
  // foreign key is (partner_id, code) → partner_codes, and partner_codes is
  // what points at partners. A direct `partners!inner` embed has no
  // relationship and PostgREST refuses the whole read (MESITA-6819).
  const seen = new Set<string>(stepped);
  for (const readyOnly of [true, false]) {
    let cursor: string | null = null;
    for (let page = 0; page < PENDING_PAGES; page++) {
      let q = admin
        .from("partner_commissions")
        .select(readyOnly ? `${COMMISSION_COLUMNS}, ${READY_EMBED}` : COMMISSION_COLUMNS)
        .eq("status", "pending")
        .eq("livemode", opts.livemode);
      if (readyOnly) q = q.eq(READY_FILTER, true);
      if (cursor) q = q.gte("created_at", cursor);
      const { data: pending, error } = await q.order("created_at", { ascending: true }).order("id", { ascending: true }).limit(opts.limit);
      if (error) {
        counts.failed++;
        logEvent("sweep_read_failed", { step: readyOnly ? "pending_ready" : "pending", error: error.message }, "error");
        return;
      }
      const rows = ((pending ?? []) as unknown as Array<CommissionRow & { partner_codes?: unknown }>).map(({ partner_codes: _, ...r }) => r as CommissionRow);
      const fresh = rows.filter((r) => !seen.has(r.id));
      for (const row of fresh) {
        if (out()) return;
        seen.add(row.id);
        try {
          const purchase = await readPurchase(admin, row.purchase_kind, row.purchase_id);
          const stage: PurchaseStage = purchase ? purchaseStage(purchase.kind, purchase.status, purchase.plan_status) : "void";
          tally(row.status, await sendCommission(admin, stripe, row, stage));
        } catch (err) {
          counts.failed++;
          logEvent("sweep_failed", { commission_id: row.id, error: errorMessage(err) }, "error");
        }
      }
      if (rows.length < opts.limit) break;
      const last = rows[rows.length - 1].created_at;
      // A page of rows this run already handled, all at the cursor: no way on.
      if (fresh.length === 0 && last === cursor) break;
      cursor = last;
    }
  }
}

/** The pending-ready read's embed and filter (MESITA-6819): commission →
 *  its code (partner_commissions_partner_code_fkey) → the code's partner
 *  (partner_codes_partner_id_fkey). Both inner, so a row whose partner is
 *  not ready is not returned. Exported for the test that pins them to the
 *  foreign keys. */
export const READY_EMBED = "partner_codes!inner(partners!inner(payouts_ready))";
export const READY_FILTER = "partner_codes.partners.payouts_ready";

/** How many pages of pending rows one sweep reads (each of the cron's
 *  limit): the cron runs every 5 minutes, so a longer backlog finishes on
 *  the next runs. */
const PENDING_PAGES = 10;

/** Step (3): MESITA-5786, a take-back that did not finish (taken_back_cents
 *  above what was reversed and owed: a Stripe failure, a runner that died,
 *  or a refund that found the row busy). Filtered in SQL before the limit
 *  (partner_commission_take_backs_open, MESITA-5935). Runs with the flag
 *  off too. */
async function sweepTakeBacks(
  admin: SupabaseClient,
  stripe: StripeCall,
  opts: { livemode: boolean; limit: number },
  counts: SyncCounts & { taken_back: number },
  out: () => boolean,
): Promise<void> {
  const { data: taking, error: takeErr } = await admin.rpc("partner_commission_take_backs_open", {
    p_livemode: opts.livemode,
    p_limit: opts.limit,
  });
  if (takeErr) {
    counts.failed++;
    logEvent("sweep_read_failed", { step: "taking_back", error: takeErr.message }, "error");
    return;
  }
  for (const row of (taking ?? []) as CommissionRow[]) {
    if (out()) return;
    try {
      const after = await finishTakeBack(admin, stripe, row);
      if (after.taken_back_cents - after.reversed_cents - after.owed_back_cents <= 0) counts.taken_back++;
    } catch (err) {
      counts.failed++;
      logEvent("sweep_failed", { commission_id: row.id, step: "taking_back", error: errorMessage(err) }, "error");
    }
  }
}
