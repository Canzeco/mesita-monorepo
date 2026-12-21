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
import { LoadFailed } from "@/components/shell/Page";
import { placeTabHref } from "@/lib/routes";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
// The method is a graphic (Pato, 2026-12-01, MESITA-5375: "the method
// selected must be really graphical … what method? red if google, llm if
// green"): both chips always show, the one used is filled.
const METHODS = [
  { key: "google", label: "Google", on: "bg-ds-mark-google-red text-ds-on-dark border-ds-mark-google-red", detail: "Measured: real visits from Google Maps Popular Times." },
  { key: "model", label: "LLM", on: "bg-ds-positive text-ds-on-dark border-ds-positive", detail: "Guessed: an LLM inferred it from the place's profile. Not measured." },
] as const;

type Table = { source: string; at: string; share: Record<string, number[]> };

/** The stored table, or null when the place has none (or a malformed one). */
function readVisitingHours(raw: unknown): Table | null {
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
  return (
    <SectionCard
      icon={<UsersIcon size={20} />}
      title="Rush table"
      subtitle="When guests come, hour by hour. Every place has 1,680 Rush units a week, all on its open hours. Not opening hours."
    >
      {weights ? (
        <>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <span className="text-ds-subhead font-medium">What method?</span>
            {METHODS.map((m) => (
              <span
                key={m.key}
                className={`rounded-full border px-5 py-2 text-ds-callout font-semibold ${
                  table?.source === m.key ? m.on : "border-border text-muted-foreground/50"
                }`}
              >
                {m.label}
              </span>
            ))}
          </div>
          <p className="text-muted-foreground mt-2 text-ds-subhead">
            {table
              ? `${METHODS.find((m) => m.key === table.source)?.detail ?? table.source} Updated ${table.at.slice(0, 10)}.`
              : "Neither yet: every open hour holds the same. Built when a place is created and on every Deep Update."}
          </p>
          <table className="mt-3 w-full table-fixed border-separate border-spacing-0.5 text-ds-caption-1 tabular-nums">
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
          <p className="text-muted-foreground text-ds-caption-2 mt-3">
            The week adds up to 1,680. A dash is a closed hour: what Google or the LLM saw there moves to the open hours.
          </p>
        </>
      ) : hasHours(row.hours) ? (
        // MESITA-5948: the shell's failure, inline in the card; Try again is a
        // fresh read of the Admin page.
        <div className="mt-5">
          <LoadFailed inline title="The Rush table didn't load." retryHref={placeTabHref(place.id, "admin")} />
        </div>
      ) : (
        <p className="text-muted-foreground mt-5 text-ds-subhead">No opening hours, so the place reads as closed all the time.</p>
      )}
    </SectionCard>
  );
}
