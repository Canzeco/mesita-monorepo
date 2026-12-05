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
//
// THE EXACT END (MESITA-5940): a minute between ticks let a quiet side end up
// to a minute after its grace. After its tick the function answers at once and
// stays on in the background (followBillsDue) until just before the next one:
// it asks when the next running ticket is due (nextBillDueMs: its clock, or a
// watched side's silence plus its grace), waits until that moment and sweeps
// again, so a quiet side ends within about a second of its stated time.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { nextBillDueMs, sweepBills, sweepSilentBills } from "./pay-bill.ts";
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

/** How long after its tick the function keeps waiting for a due ticket: the
 *  next tick, a minute after this one, takes over from there. */
export const FOLLOW_WINDOW_MS = 55_000;
/** A sweep runs this long after the due moment, so the silence has reached
 *  the grace on the database's clock too. */
export const DUE_SLACK_MS = 500;
/** At most this many follow-up sweeps per tick. */
export const FOLLOW_MAX_SWEEPS = 30;

export type FollowDeps = SweepDeps & {
  /** The next due moment after `nowMs`; nextBillDueMs by default. */
  nextDue?: (nowMs: number) => Promise<number | null>;
  sleep?: (ms: number) => Promise<void>;
};

/** After a tick started at `startedMs`: wait for each ticket due before the
 *  window closes and sweep at its moment. Returns the follow-up reports. A
 *  failed lookup stops the follow-up; the next tick sweeps everything due. */
export async function followBillsDue(deps: FollowDeps, startedMs: number): Promise<SweepReport[]> {
  const nextDue = deps.nextDue ?? ((nowMs: number) => nextBillDueMs(deps.admin, deps.livemode, nowMs));
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const until = startedMs + FOLLOW_WINDOW_MS;
  const reports: SweepReport[] = [];
  while (reports.length < FOLLOW_MAX_SWEEPS) {
    let due: number | null;
    try {
      due = await nextDue(deps.now());
    } catch (err) {
      console.error("[bills-sweep] next due", errorMessage(err));
      break;
    }
    if (due === null || due + DUE_SLACK_MS > until) break;
    const wait = due + DUE_SLACK_MS - deps.now();
    if (wait > 0) await sleep(wait);
    const report = await runBillsSweep(deps);
    reports.push(report);
    if (report.timer.ended + report.silent.ended > 0) console.log("[bills-sweep] on time", JSON.stringify(report));
  }
  return reports;
}
