// The bill sweep's tick (MESITA-5720): no visit ticket stays open past its
// clock for more than a minute. Every minute cron-bills-sweep runs ONE tick of
// this, and nothing else does (the money settle tick, every 5 minutes, used to
// carry it):
//   sweepBills        a ticket past its ten minutes ends by the timer
//                     (MESITA-5236): its hold comes back and the guest is told
//   sweepSilentBills  a ticket whose side went silent on its turn ends as that
//                     side leaving, minutes before its clock would (MESITA-5273)
//
// Every end goes through endTicket → pay_bill_end, one locked transaction that
// refuses a paid bill and one whose payment is going through, and answers
// `already` to a second end. So two ticks meeting on one ticket end it once,
// and the guest is told once.
//
// Each sweep is isolated: one that throws is logged and reported in `errors`,
// and the other still runs.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { sweepBills, sweepSilentBills } from "./pay-bill.ts";
import { errorMessage } from "../core/errors.ts";

export type SweepCount = { ended: number; failed: number };

export type SweepReport = {
  /** Past their clock, ended by the timer. */
  timer: SweepCount;
  /** A silent side, ended as `left:<side>`. */
  silent: SweepCount;
  /** The sweeps that threw this tick: "timer", "silent". */
  errors: string[];
  ms: number;
};

export type SweepDeps = {
  admin: SupabaseClient;
  livemode: boolean;
  now: () => number;
};

export async function runBillsSweep(deps: SweepDeps): Promise<SweepReport> {
  const started = deps.now();
  const report: SweepReport = { timer: { ended: 0, failed: 0 }, silent: { ended: 0, failed: 0 }, errors: [], ms: 0 };
  try {
    report.timer = await sweepBills(deps.admin, deps.livemode, deps.now());
  } catch (err) {
    report.errors.push("timer");
    console.error("[bills-sweep] timer", errorMessage(err));
  }
  try {
    report.silent = await sweepSilentBills(deps.admin, deps.livemode, deps.now());
  } catch (err) {
    report.errors.push("silent");
    console.error("[bills-sweep] silent", errorMessage(err));
  }
  report.ms = deps.now() - started;
  return report;
}
