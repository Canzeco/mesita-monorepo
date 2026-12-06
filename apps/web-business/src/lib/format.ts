import { dateLocale } from "@/i18n/date-locale";

/** The console's one English date form (MESITA-6038): day before month,
 *  "21 Nov 2026", and a 24-hour clock, "14:32". Every date the console prints
 *  in English passes this to dateLocale, so no page says "Mar 4, 2:32 PM"
 *  beside another's "4 Mar, 14:32". */
export const ENGLISH_DATES = "en-GB";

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
 * A date as "4 Mar 2027" in one fixed time zone (MESITA-3632), so the
 * server and the browser print the same day. Premier has no place time
 * zone, so it uses the default. "" when the date does not parse.
 */
export function day(iso: string | null | undefined, tz = "America/Monterrey", lng?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  // In the console's language when given (MESITA-5954): "4 mar 2027".
  return d.toLocaleDateString(dateLocale(lng, ENGLISH_DATES), { month: "short", day: "numeric", year: "numeric", timeZone: tz });
}
