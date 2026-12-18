// Settings › Etcetera › the labels and the phone-list classes the limits, hits,
// suspended guests and closed tickets share.

import type { AdminLimit, LimitHit } from "./actions";

export type Limits = { limits: AdminLimit[]; hits: LimitHit[]; hitsCap: number | null };

/** 3600 → "1 hour", 86400 → "1 day", 2592000 → "30 days". */
export function windowLabel(seconds: number | null): string {
  if (seconds == null) return "—";
  const units: [number, string][] = [
    [86_400, "day"],
    [3_600, "hour"],
    [60, "minute"],
  ];
  for (const [size, unit] of units) {
    if (seconds % size === 0) {
      const n = seconds / size;
      return `${n} ${unit}${n === 1 ? "" : "s"}`;
    }
  }
  return `${seconds} seconds`;
}

/** A hash is 64 characters: the first 12 tell two subjects apart on a phone; the whole value is in the tooltip. */
export function shortSubject(subject: string): string {
  return subject.length > 16 ? `${subject.slice(0, 12)}…` : subject;
}

/** "1 thing" / "3 things": the count a card's right slot shows. */
export function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The phone list frame the hits, suspensions and closures share below md. */
export const STACK_CLASS = "divide-border flex flex-col divide-y md:hidden";
export const STACK_ROW_CLASS =
  "flex min-w-0 flex-col gap-1 py-3 text-sm first:pt-0 last:pb-0";
