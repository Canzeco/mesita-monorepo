// The referral commission, the cron's pass (MESITA-7034, MESITA-7132):
// cron-partner-transfers-sync's syncPartnerCommissions. It records what a
// settle path missed and keeps the facts of the commissions that can still
// change by themselves. It sends no money: staff do.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import { errorMessage } from "../core/errors.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { type CommissionPurchase, type CommissionRow, logEvent, purchaseStage } from "./commission-rules.ts";
import { recordCommission, refreshCommission, syncCommission } from "./commission.ts";

/** How far back the pass looks for a purchase whose commission a settle path
 *  missed. */
const BACKFILL_DAYS = 30;

/** How long one pass may start new rows (MESITA-5950). pg_cron's request
 *  gives up at 50 s; a pass stops starting rows at 40 s and the next one, 5
 *  minutes later, goes on with the row looked at longest ago. */
export const SWEEP_BUDGET_MS = 40_000;

export type SweepOpts = {
  livemode: boolean;
  limit: number;
  /** The backfill window's now (a fixed time in tests). */
  nowMs?: number;
  /** The wall clock the budget is read on (Date.now; a fake in tests). */
  clock?: () => number;
  /** SWEEP_BUDGET_MS unless given. */
  budgetMs?: number;
};

export type SweepCounts = {
  recorded: number;
  stepped: number;
  failed: number;
  /** genesis_partners is off: nothing was recorded. */
  skipped?: "flag_off";
  /** Set when the pass stopped at its time budget with rows left. */
  stopped?: "time_budget";
};

/** One pass in this Stripe mode. (1) Every commission whose purchase is not
 *  final, whose available date is not read, or whose charge is disputed is
 *  read again (partner_commissions_to_step: filtered before the limit, the
 *  row looked at longest ago first). (2) Every recent coded purchase with no
 *  commission gets one (partner_commissions_missing), behind
 *  genesis_partners. A failure is logged and counted; one row never stops
 *  the others. */
export async function syncPartnerCommissions(admin: SupabaseClient, stripe: StripeCall, opts: SweepOpts): Promise<SweepCounts> {
  const counts: SweepCounts = { recorded: 0, stepped: 0, failed: 0 };
  const clock = opts.clock ?? Date.now;
  const deadline = clock() + (opts.budgetMs ?? SWEEP_BUDGET_MS);
  const each = async <T>(rows: T[], step: (row: T) => Promise<void>, what: (row: T) => Record<string, unknown>) => {
    for (const row of rows) {
      if (clock() >= deadline) {
        counts.stopped = "time_budget";
        return;
      }
      try {
        await step(row);
      } catch (err) {
        counts.failed++;
        logEvent("sweep_failed", { ...what(row), error: errorMessage(err) }, "error");
      }
    }
  };
  const read = async <T>(fn: string, args: Record<string, unknown>): Promise<T[]> => {
    const { data, error } = await admin.rpc(fn, { p_livemode: opts.livemode, p_limit: opts.limit, ...args });
    if (!error) return (data ?? []) as T[];
    counts.failed++;
    logEvent("sweep_read_failed", { step: fn, error: error.message }, "error");
    return [];
  };

  await each(
    await read<CommissionRow>("partner_commissions_to_step", {}),
    async (row) => {
      await refreshCommission(admin, stripe, row);
      counts.stepped++;
    },
    (row) => ({ commission_id: row.id }),
  );

  if (!(await flagOn(admin, "genesis_partners"))) counts.skipped = "flag_off";
  else if (!counts.stopped) {
    const since = new Date((opts.nowMs ?? Date.now()) - BACKFILL_DAYS * 86_400_000).toISOString();
    await each(
      await read<CommissionPurchase>("partner_commissions_missing", { p_since: since }),
      async (p) => {
        const row = await recordCommission(admin, stripe, p);
        if (!row) return;
        counts.recorded++;
        await syncCommission(admin, stripe, row, purchaseStage(p.kind, p.status, p.plan_status));
      },
      (p) => ({ purchase_kind: p.kind, purchase_id: p.id }),
    );
  }
  if (counts.stopped) logEvent("sweep_stopped", { ...counts });
  return counts;
}
