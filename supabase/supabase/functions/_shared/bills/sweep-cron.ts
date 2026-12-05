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
//
// The place hears one message per tick (MESITA-5892): both sweeps gather the
// places whose tickets they ended, and the tick tells each place once at the
// end, { kind: "bill" } with no id, never once per ticket.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { sweepBills, sweepSilentBills } from "./pay-bill.ts";
import { tellPlaces } from "../business/place-live.ts";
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
  /** Tells each place once; tellPlaces by default. */
  tell?: (places: Set<string>) => Promise<unknown>;
};

export async function runBillsSweep(deps: SweepDeps): Promise<SweepReport> {
  const started = deps.now();
  const report: SweepReport = { timer: { ended: 0, failed: 0 }, silent: { ended: 0, failed: 0 }, errors: [], ms: 0 };
  const places = new Set<string>();
  try {
    report.timer = await sweepBills(deps.admin, deps.livemode, deps.now(), places);
  } catch (err) {
    report.errors.push("timer");
    console.error("[bills-sweep] timer", errorMessage(err));
  }
  try {
    report.silent = await sweepSilentBills(deps.admin, deps.livemode, deps.now(), places);
  } catch (err) {
    report.errors.push("silent");
    console.error("[bills-sweep] silent", errorMessage(err));
  }
  if (places.size > 0) {
    try {
      await (deps.tell ?? ((p: Set<string>) => tellPlaces(deps.admin, "bill", p)))(places);
    } catch (err) {
      console.error("[bills-sweep] tell", errorMessage(err));
    }
  }
  report.ms = deps.now() - started;
  return report;
}
