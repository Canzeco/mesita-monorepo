// Timing's hour weights (MESITA-5408). Pato, 2026-12-01: "Put that array in
// Discovery, visible, in a new box … save the array and display its values."
// Read only: the 168 values are stored in the code and the database
// (catalog.ts TIMING_HOUR_WEIGHTS, the twin of the server's and of
// public.discovery_timing_weights()), so the box has no Save.

import { Clock } from "lucide-react";
import { SectionCard } from "@/components/admin-ui";
import { TIMING_HOUR_WEIGHTS } from "./catalog";

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const DAYS = Array.from({ length: TIMING_HOUR_WEIGHTS.length / 24 }, (_, d) => d);
const TOTAL = TIMING_HOUR_WEIGHTS.reduce((a, b) => a + b, 0);
const share = (from: number, to: number) =>
  `${((TIMING_HOUR_WEIGHTS.slice(from, to).reduce((a, b) => a + b, 0) / TOTAL) * 100).toFixed(1)}%`;

export function TimingWeightsBox() {
  return (
    <SectionCard
      id="s-timing"
      icon={<Clock />}
      title="Timing hour weights"
      subtitle="How much each hour ahead counts when Timing reads a place's Rush table. 168 values, one per hour of the week ahead."
      className="scroll-mt-20"
    >
      <div className="mt-4 flex flex-col gap-3">
        <code className="bg-muted text-foreground w-fit rounded-md px-2 py-1 text-xs">
          Timing = ((1 + Σ weight × Rush ÷ Σ weights) / 11) ^ Timing exponent
        </code>
        <div className="overflow-x-auto pb-2">
          <table className="text-xs tabular-nums">
            <thead>
              <tr className="text-muted-foreground">
                <th className="pr-4 text-left font-medium whitespace-nowrap">Hours ahead</th>
                {HOURS.map((h) => (
                  <th key={h} className="px-1.5 text-right font-medium">
                    +{h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {DAYS.map((d) => (
                <tr key={d}>
                  <th className="text-muted-foreground pr-4 text-left font-medium whitespace-nowrap">
                    {d === 0 ? "Now" : `+${d} d`}
                  </th>
                  {HOURS.map((h) => (
                    <td key={h} className="px-1.5 text-right">
                      {TIMING_HOUR_WEIGHTS[d * 24 + h].toFixed(2)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-muted-foreground text-xs">
          Row &quot;Now&quot;, column +0 is this hour; each row is one more day ahead. This hour is {share(0, 1)} of
          the week&apos;s weight, the first day {share(0, 24)}, the other six days {share(24, TIMING_HOUR_WEIGHTS.length)}.
          The values are fixed in the code and the database; each lane&apos;s Timing exponent, in Lanes, sets how hard
          Timing moves the score.
        </p>
      </div>
    </SectionCard>
  );
}
