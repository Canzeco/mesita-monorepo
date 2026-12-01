"use client";

// Visiting hours (MESITA-5287, Pato: "in admin a box that says Visiting
// Hours … not the same as opening hours"): staff only. WHEN guests come, hour
// by hour, as Rush units (MESITA-5364, Pato: "1680 Rush Units. one per hour"):
// every place has 1,680 a week, 10 is a normal hour. Read-only: Create and
// Deep Update build the table from Google's Popular Times, else an AI estimate
// (`place_profiles.visiting_hours`). Discovery's Timing reads the same table.
// Hours run down and days across so it fits a phone with no sideways scroll.

import { UsersIcon } from "@phosphor-icons/react/dist/ssr";
import type { AdminPlace } from "../actions";
import { SectionCard } from "@/components/ui/manage";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
// The method always shows, above the table (Pato, 2026-12-01, MESITA-5370:
// "always mention method: Google, LLM … was it canonic data from Google or
// inferred by LLM").
const METHOD: Record<string, { label: string; detail: string }> = {
  google: { label: "Google", detail: "measured: Google Maps Popular Times" },
  model: { label: "LLM", detail: "inferred by an LLM from the place's profile, not measured" },
};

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
    if (!Array.isArray(row) || row.length !== HOURS.length || !row.every((v) => typeof v === "number")) return null;
  }
  return { source: t.source, at: t.at, share: share as Record<string, number[]> };
}

/** Rush units, whole above 10 and one decimal below. */
const units = (v: number) => (v >= 10 ? v.toFixed(0) : v.toFixed(1));

/** place_profiles.visiting_weights: 168 Rush units (index dow*24 + hour, dow 0
 *  = Sunday), all 1,680 on the open hours (MESITA-5371). What ranking reads. */
function readRush(raw: unknown): number[] | null {
  return Array.isArray(raw) && raw.length === 168 && raw.every((v) => typeof v === "number") ? (raw as number[]) : null;
}
/** Any day with at least one range: the place has opening hours. */
function hasHours(raw: unknown): boolean {
  return !!raw && typeof raw === "object" && Object.values(raw as Record<string, unknown>).some((v) => Array.isArray(v) && v.length > 0);
}
const DOW: Record<string, number> = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };

export function VisitingHoursCard({ place }: { place: AdminPlace }) {
  const row = place as Record<string, unknown>;
  const table = readVisitingHours(row.visiting_hours);
  const weights = readRush(row.visiting_weights);
  const rush = (d: string, h: number) => (weights ? weights[DOW[d] * 24 + h] : 0);
  const peak = weights ? Math.max(...weights, 0) : 0;
  const method = table ? METHOD[table.source] : null;
  return (
    <SectionCard
      icon={<UsersIcon size={20} />}
      title="Rush table"
      subtitle="When guests come, hour by hour. Every place has 1,680 Rush units a week, all on its open hours. Not opening hours."
    >
      {weights ? (
        <>
          <p className="mt-5 text-sm">
            <span className="font-medium">Method: {method?.label ?? "Even split"}</span>
            <span className="text-muted-foreground">
              {" · "}
              {table
                ? `${method?.detail ?? table.source} · updated ${table.at.slice(0, 10)}`
                : "no visiting data yet, so every open hour holds the same. Built when a place is created and on every Deep Update."}
            </span>
          </p>
          <table className="mt-3 w-full table-fixed border-separate border-spacing-0.5 text-xs tabular-nums">
            <thead>
              <tr className="text-muted-foreground">
                <th className="w-10 text-left font-medium">Hour</th>
                {DAYS.map((d) => (
                  <th key={d} className="font-medium capitalize">{d.slice(0, 3)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {HOURS.map((h) => (
                <tr key={h}>
                  <th className="text-muted-foreground text-left font-medium">{String(h).padStart(2, "0")}</th>
                  {DAYS.map((d) => {
                    const v = rush(d, h);
                    return (
                      <td
                        key={d}
                        className="rounded-md px-0.5 py-1 text-center"
                        // The busier the hour, the darker the cell (0–35% ink).
                        style={{
                          backgroundColor: `color-mix(in srgb, currentColor ${peak > 0 ? Math.round((v / peak) * 35) : 0}%, transparent)`,
                        }}
                      >
                        {v > 0 ? units(v) : <span className="text-muted-foreground/60">–</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-muted-foreground type-meta mt-3">
            The week adds up to 1,680. A dash is a closed hour: what Google or the LLM saw there moves to the open hours.
          </p>
        </>
      ) : (
        <p className="text-muted-foreground mt-5 text-sm">
          {hasHours(row.hours)
            ? "The Rush table did not load. Reload the page."
            : "No opening hours, so the place reads as closed all the time."}
        </p>
      )}
    </SectionCard>
  );
}
