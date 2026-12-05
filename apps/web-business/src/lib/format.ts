import { dateLocale } from "@/i18n/date-locale";

export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString(undefined, {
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

/**
 * A date as "Mar 4, 2027" in one fixed time zone (MESITA-3632), so the
 * server and the browser print the same day. Premier has no place time
 * zone, so it uses the default. "" when the date does not parse.
 */
export function day(iso: string | null | undefined, tz = "America/Monterrey", lng?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  // In the console's language when given (MESITA-5954): "4 mar 2027".
  return d.toLocaleDateString(dateLocale(lng), { month: "short", day: "numeric", year: "numeric", timeZone: tz });
}
