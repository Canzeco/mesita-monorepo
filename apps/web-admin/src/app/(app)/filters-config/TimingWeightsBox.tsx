// Timing's periods (MESITA-5421; the 168 hour weights of MESITA-5408 before).
// Read only: the periods are fixed in the code and the database (catalog.ts
// TIMING_PERIOD_HOURS, the twin of the server's and of
// public.discovery_timing_periods()), so the box has no Save.

import { Clock } from "lucide-react";
import { SectionCard } from "@/components/admin-ui";
import { TIMING_OPEN_NOW, TIMING_PERIOD_HOURS } from "./catalog";

const COUNT = 1 + TIMING_PERIOD_HOURS.length;

/** One row per period: p0 is this hour, then each span starts where the last ended. */
const ROWS: readonly { name: string; ahead: string; hours: number; reads: string }[] = [
  { name: "p0", ahead: "now", hours: 1, reads: `Open this minute: ${TIMING_OPEN_NOW}. Closed: 0` },
  ...TIMING_PERIOD_HOURS.map((hours, i) => {
    const from = 1 + TIMING_PERIOD_HOURS.slice(0, i).reduce((a, b) => a + b, 0);
    const to = from + hours - 1;
    return {
      name: `p${i + 1}`,
      ahead: hours === 1 ? `+${from}` : `+${from} to +${to}`,
      hours,
      reads: to >= 168 ? "Average Rush, cycling past the end of the week" : hours === 1 ? "Rush of that hour" : "Average Rush",
    };
  }),
];

export function TimingWeightsBox() {
  return (
    <SectionCard
      id="s-timing"
      icon={<Clock />}
      title="Timing periods"
      subtitle="How Timing reads a place's Rush table from this hour: six periods, each worth the same."
      className="scroll-mt-20"
    >
      <div className="mt-4 flex flex-col gap-3">
        <code className="bg-muted text-foreground w-fit rounded-md px-2 py-1 text-xs">
          Timing = (average of p0 … p{COUNT - 1}) ^ Timing exponent
        </code>
        <table className="w-fit text-xs tabular-nums">
          <thead>
            <tr className="text-muted-foreground">
              <th className="pr-6 text-left font-medium">Period</th>
              <th className="pr-6 text-left font-medium">Hours ahead</th>
              <th className="pr-6 text-right font-medium">Hours</th>
              <th className="pr-6 text-left font-medium">Reads</th>
              <th className="text-right font-medium">Worth</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.name}>
                <th className="text-muted-foreground pr-6 text-left font-medium">{r.name}</th>
                <td className="pr-6 whitespace-nowrap">{r.ahead}</td>
                <td className="pr-6 text-right">{r.hours}</td>
                <td className="pr-6">{r.reads}</td>
                <td className="text-right">1/{COUNT}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-muted-foreground text-xs">
          Rush is read with an average hour of the week as 1, so a result of 1 leaves the score as it is. p0 is the
          same Open or Closed the guest sees on the card. The periods are fixed in the code and the database; each
          lane&apos;s Timing exponent, in Lanes, sets how hard Timing moves the score.
        </p>
      </div>
    </SectionCard>
  );
}
