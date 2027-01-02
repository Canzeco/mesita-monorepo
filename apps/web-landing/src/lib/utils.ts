import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

import { DS_NAMES } from "@/generated/design-system";

// The `ds-` utilities are named steps, not colours: unextended, twMerge reads
// `text-ds-subhead` as a colour and drops it beside `text-ds-ink`.
const twMerge = extendTailwindMerge({ extend: { theme: DS_NAMES } });

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Great-circle distance in km between two points (haversine). */
export function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "1.4 km" under 10, "12 km" beyond. */
export function formatKm(km: number): string {
  return `${km < 10 ? km.toFixed(1) : Math.round(km).toString()} km`;
}

/** Compact count for chips: 1.2K / 12K / 1.5M, a trailing ".0" dropped. A
 *  value that rounds up to 1000 moves to the next unit (999,950 → "1M"). */
export function formatCompactCount(n: number, exact = false): string {
  const trim = (v: string) => v.replace(/\.0$/, "");
  if (n >= 1_000_000) return `${trim((n / 1_000_000).toFixed(1))}M`;
  if (exact && n >= 1000) return n.toLocaleString("en-US");
  if (n >= 1_000) {
    const k = trim((n / 1_000).toFixed(n >= 10_000 ? 0 : 1));
    return Number(k) >= 1000 ? "1M" : `${k}K`;
  }
  return n.toString();
}
