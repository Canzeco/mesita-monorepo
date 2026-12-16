import { moneyLabel, moneyParts } from "@mesita/place-profile/lib/money";

/** Every amount the console prints (MESITA-5829, Genesis Rule 4): the shared
 *  one format, "MX$1,150", "US$29", "MX$170.50", never a bare "$"; an unknown
 *  currency names its code. Amounts are whole cents of `currency`; null reads
 *  "—". `digits` fixes the decimals for provider costs that go below a cent
 *  ("US$0.004" is 0.4 cents with digits 3): the currency mark still comes from
 *  `moneyLabel`, so the two never disagree. */
export function money(cents: number | null | undefined, currency: string, opts: { digits?: number } = {}): string {
  if (cents == null || !Number.isFinite(cents)) return "—";
  if (opts.digits === undefined) return moneyLabel(cents, currency);
  // The marks come from the one format's own pieces (MESITA-5889), never cut
  // out of a label, so "US$0.004" and "US$29" always agree.
  const p = moneyParts(cents, currency, { digits: opts.digits });
  return `${p.sign}${p.prefix}${p.amount}${p.suffix}`;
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

/** A day that is a UTC day, such as the one Stripe gives for money to arrive:
 *  in Mexico City's time it would read as the day before. */
export function formatUtcDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });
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

/** A whole count with thousands separators: "1,234". */
export function formatCount(n: number): string {
  return n.toLocaleString("en-US");
}

/** A stored code as a label: first letter upper, underscores as spaces
 *  ("super_admin" → "Super admin"). */
export function humanizeCode(code: string): string {
  return code.charAt(0).toUpperCase() + code.slice(1).replace(/_/g, " ");
}

/** A count and its noun: "1 place", "1,234 places". */
export function formatCountOf(n: number, one: string, many: string): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}
