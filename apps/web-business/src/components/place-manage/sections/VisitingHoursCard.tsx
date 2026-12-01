"use client";

// Visiting hours (MESITA-5287, Pato: "in admin a box that says Visiting
// Hours … not the same as opening hours"): staff only. WHEN guests come, as the
// share of the place's own week in each 3-hour block. Read-only: Deep Update
// builds it from Google's Popular Times, else an AI estimate
// (`place_profiles.visiting_hours`). Discovery's Timing reads the same table.

import { UsersIcon } from "@phosphor-icons/react/dist/ssr";
import type { AdminPlace } from "../actions";
import { SectionCard } from "@/components/ui/manage";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
const BLOCKS = ["00–03", "03–06", "06–09", "09–12", "12–15", "15–18", "18–21", "21–24"];
const SOURCE: Record<string, string> = { google: "Google", model: "Estimated by AI" };

type Table = { source: string; at: string; share: Record<string, number[]> };

/** The stored table, or null when the place has none (or a malformed one). */
export function readVisitingHours(raw: unknown): Table | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as { source?: unknown; at?: unknown; share?: unknown };
  if (typeof t.source !== "string" || typeof t.at !== "string") return null;
  if (!t.share || typeof t.share !== "object") return null;
  const share = t.share as Record<string, unknown>;
  for (const d of DAYS) {
    const row = share[d];
    if (!Array.isArray(row) || row.length !== BLOCKS.length || !row.every((v) => typeof v === "number")) return null;
  }
  return { source: t.source, at: t.at, share: share as Record<string, number[]> };
}

const pct = (v: number) => (v >= 10 ? v.toFixed(0) : v.toFixed(1)) + "%";

export function VisitingHoursCard({ place }: { place: AdminPlace }) {
  const table = readVisitingHours((place as Record<string, unknown>).visiting_hours);
  const peak = table ? Math.max(...DAYS.flatMap((d) => table.share[d]), 0) : 0;
  return (
    <SectionCard
      icon={<UsersIcon size={20} />}
      title="Visiting hours"
      subtitle="When guests come, as a share of the week. Not opening hours."
    >
      {table ? (
        <>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[34rem] border-separate border-spacing-1 text-xs tabular-nums">
              <thead>
                <tr className="text-muted-foreground">
                  <th className="text-left font-medium">Day</th>
                  {BLOCKS.map((b) => (
                    <th key={b} className="font-medium">{b}</th>
                  ))}
                  <th className="text-right font-medium">Day total</th>
                </tr>
              </thead>
              <tbody>
                {DAYS.map((d) => {
                  const row = table.share[d];
                  return (
                    <tr key={d}>
                      <th className="text-left text-sm font-medium capitalize">{d}</th>
                      {row.map((v, i) => (
                        <td
                          key={i}
                          className="rounded-md px-1 py-1.5 text-center"
                          // The busier the block, the darker the cell (0–35% ink).
                          style={{
                            backgroundColor: `color-mix(in srgb, currentColor ${peak > 0 ? Math.round((v / peak) * 35) : 0}%, transparent)`,
                          }}
                        >
                          {v > 0 ? pct(v) : <span className="text-muted-foreground/60">0</span>}
                        </td>
                      ))}
                      <td className="text-muted-foreground text-right">{pct(row.reduce((a, b) => a + b, 0))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-muted-foreground type-meta mt-3">
            Source: {SOURCE[table.source] ?? table.source} · updated {table.at.slice(0, 10)}. The week adds up to 100%.
          </p>
        </>
      ) : (
        <p className="text-muted-foreground mt-5 text-sm">Not measured yet. It is built when a place is created and on every Deep Update.</p>
      )}
    </SectionCard>
  );
}
