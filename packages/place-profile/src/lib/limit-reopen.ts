// WHEN BUYING OPENS AGAIN (MESITA-5896). A buy refused `daily_limit` carries
// `retry_at`, the moment limit_take frees a slot. The window rolls (24 hours
// from each purchase, not a calendar day), so "tomorrow" was wrong as often
// as right: the line says the time instead, in the guest's own clock and
// language. Web (place-profile's Offers, web-consumer's Pay Bill box) and
// the phone (sync-shared copies this file) read the one rule.
//
// Pure: no imports, no browser globals. `nowMs` comes in so the tests pin it.

/** The catalog key the line reads, and the values it fills. */
export type LimitReopenLine =
  /** No usable retry_at, or it already passed: "Try again later". */
  | { key: "dailyLimit"; values: Record<string, never> }
  /** Later today: "You can buy again at 4:05 PM". */
  | { key: "dailyLimitToday"; values: { time: string } }
  /** Tomorrow: "You can buy again tomorrow at 9:30 AM". */
  | { key: "dailyLimitTomorrow"; values: { time: string } }
  /** Further out (a window Pato set longer than a day): the date and time. */
  | { key: "dailyLimitOn"; values: { date: string } };

const DAY_MS = 86_400_000;

/** The local calendar day of an instant, as one comparable number. */
function localDay(ms: number): number {
  const d = new Date(ms);
  return d.getFullYear() * 10_000 + (d.getMonth() + 1) * 100 + d.getDate();
}

/** Which line a `daily_limit` refusal shows, from its `retry_at`. */
export function limitReopenLine(retryAt: string | null | undefined, nowMs: number, locale: string): LimitReopenLine {
  const at = typeof retryAt === "string" ? Date.parse(retryAt) : Number.NaN;
  if (!Number.isFinite(at) || at <= nowMs) return { key: "dailyLimit", values: {} };
  const time = new Date(at).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const day = localDay(at);
  if (day === localDay(nowMs)) return { key: "dailyLimitToday", values: { time } };
  // Noon of today plus a day is tomorrow whatever the clock change.
  const noon = new Date(nowMs);
  noon.setHours(12, 0, 0, 0);
  if (day === localDay(noon.getTime() + DAY_MS)) return { key: "dailyLimitTomorrow", values: { time } };
  const date = new Date(at).toLocaleString(locale, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  return { key: "dailyLimitOn", values: { date } };
}
