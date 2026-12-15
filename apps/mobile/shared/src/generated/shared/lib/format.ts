export function firstInitial(name: string, fallback = "·"): string {
  return name.trim().slice(0, 1).toUpperCase() || fallback;
}

export function formatRating(rating: number | null | undefined): string | null {
  return rating != null ? rating.toFixed(1) : null;
}

const FUTURE_SKEW_MS = 5 * 60_000;

export function relativeLabel(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return undefined;
  const diff = Date.now() - t;
  // A date ahead of this clock is a skewed clock or a bad row: "just now"
  // within five minutes of skew, no label past that, never "just now" for
  // next week.
  if (diff < -FUTURE_SKEW_MS) return undefined;
  if (diff < 60_000) return "just now";
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? "" : "s"} ago`;
  const years = Math.floor(months / 12);
  return `${years} year${years === 1 ? "" : "s"} ago`;
}

/** Place-detail distance chip: "2.4 km". Callers pass a distance above zero
 *  (zero means "couldn't calculate" and the chip is left out). */
export function formatDistanceKm(km: number): string {
  return `${km} km`;
}

/** Compact count for chips: 1.2K / 12K / 1.5M. When `exact`, keep mid-range
 *  counts as locale integers (e.g. review totals as "1,891"). The unit is
 *  chosen after rounding, so 999,950 reads "1.0M", never "1000K", and 9,950
 *  reads "10K", never "10.0K". */
export function formatCompactCount(n: number, exact = false): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (exact && n >= 1000) return n.toLocaleString("en-US");
  if (n >= 1_000) {
    // 9,950 and up rounds to whole thousands ("10K"); 999,500 and up rounds
    // into the millions.
    if (n < 9_950) return `${(n / 1_000).toFixed(1)}K`;
    const k = Math.round(n / 1_000);
    return k >= 1_000 ? "1.0M" : `${k}K`;
  }
  return n.toString();
}
