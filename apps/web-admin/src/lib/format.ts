import { moneyLabel } from "@mesita/place-profile/lib/money";

/** Every amount the console prints (MESITA-5829, Genesis Rule 4): the shared
 *  one format, "MX$1,150", "US$29", "MX$170.50", never a bare "$"; an unknown
 *  currency names its code. Amounts are whole cents of `currency`; null reads
 *  "—". `digits` fixes the decimals for provider costs that go below a cent
 *  ("US$0.004" is 0.4 cents with digits 3): the currency mark still comes from
 *  `moneyLabel`, so the two never disagree. */
export function money(cents: number | null | undefined, currency: string, opts: { digits?: number } = {}): string {
  if (cents == null || !Number.isFinite(cents)) return "—";
  if (opts.digits === undefined) return moneyLabel(cents, currency);
  // The label of one unit is the currency's mark around a lone "1"
  // ("US$1", "€1", "XYZ 1", "1 X1"); the amount takes the first "1"'s place.
  const amount = (Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: opts.digits, maximumFractionDigits: opts.digits });
  return `${cents < 0 ? "-" : ""}${moneyLabel(100, currency).replace("1", amount)}`;
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-US", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

// Timezone-independent absolute stamp ("2026-06-25 07:36 UTC"). Derived
// purely from the ISO string so it renders identically on server and
// client — safe to show during SSR / first paint without a hydration
// mismatch.
export function formatAbsoluteUtc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

/** Date and time in Mexico City, the same on server and client. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", { timeZone: "America/Mexico_City", dateStyle: "medium", timeStyle: "short" });
}
