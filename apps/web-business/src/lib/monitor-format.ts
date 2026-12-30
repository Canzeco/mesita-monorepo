// Monitor's formats (monitor.ts): money, times, short ids and raw words, the
// one way every list says them.
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { dateLocale } from "@/i18n/date-locale";
import { ENGLISH_DATES } from "@/lib/format";
import type { CurrencyTotal } from "@/lib/monitor-types";
import { word } from "@/i18n/word";

// ── Formats ─────────────────────────────────────────────────────────────

/** "MX$1,200", "US$170.50": the one money format, in the currency given.
 *  There is no default (MESITA-5850): a caller passes the row's currency, or
 *  the place's for a total, and one that has neither does not compile. */
export function money(cents: number, currency: string): string {
  return moneyLabel(cents, currency);
}

/** A total per currency, one line each ("MX$1,200" over "US$80"); a dash
 *  when the server answered no currency at all (MESITA-5868). */
export function moneyLines(totals: CurrencyTotal[] | null | undefined): string {
  return totals?.length ? totals.map((t) => money(t.cents, t.currency)).join("\n") : "—";
}

/** Whether a list answer names its currency, on the page and on every row.
 *  One that does not (a server from before MESITA-5850, for the minutes a
 *  deploy takes) is not shown: no screen guesses a currency. */
export function namesCurrency(page: { currency?: unknown; rows?: Array<{ currency?: unknown }> | null }): boolean {
  const named = (v: unknown) => typeof v === "string" && v.trim() !== "";
  return named(page.currency) && (page.rows ?? []).every((r) => named(r.currency));
}

/** MESITA-5832: a list read with no currency named answers this code; the
 *  page says `monitor.currencyMissing` in the owner's language. */
export const CURRENCY_MISSING = "currency_missing";

/** "21 Nov, 14:32"; the year only when it is not this year. In the
 *  console's language when given ("21 nov, 14:32", MESITA-5954). The one
 *  clock every Monitor page and the Views log print (MESITA-6038): English
 *  is ENGLISH_DATES, day before month, and every language reads 24-hour. A
 *  stamp that does not parse is a dash, never "Invalid Date". */
export function when(iso: string, timezone: string, lng?: string | null): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const thisYear = new Date().toLocaleString(ENGLISH_DATES, { year: "numeric", timeZone: timezone });
  const year = d.toLocaleString(ENGLISH_DATES, { year: "numeric", timeZone: timezone });
  const day = d.toLocaleString(dateLocale(lng, ENGLISH_DATES), { day: "numeric", month: "short", timeZone: timezone });
  const time = d.toLocaleString(ENGLISH_DATES, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: timezone });
  return `${day}${year === thisYear ? "" : ` ${year}`}, ${time}`;
}

/** "23 Nov" for a payout's arrival, in the console's language when given; a
 *  dash for a date that does not parse. */
export function day(iso: string, timezone: string, lng?: string | null): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(dateLocale(lng, ENGLISH_DATES), { day: "numeric", month: "short", timeZone: timezone });
}

/** A private member's open or like (MESITA-8185) carries its UTC day alone:
 *  "20 Dec", never an hour. Any other event reads as `when`. */
export function eventWhen(e: { at: string; day?: string }, timezone: string, lng?: string | null): string {
  if (!e.day) return when(e.at, timezone, lng);
  const year = e.day.slice(0, 4);
  return `${day(`${e.day}T12:00:00Z`, "UTC", lng)}${year === String(new Date().getUTCFullYear()) ? "" : ` ${year}`}`;
}

/** "2026-11-21T14:32:05-06:00": an instant as ISO-8601 in the place's own
 *  time with its offset, for every CSV export (MESITA-6026). */
export function isoLocal(iso: string, timezone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const local = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
  const offset = Math.round((Date.parse(`${local}Z`) - Math.floor(d.getTime() / 1000) * 1000) / 60000);
  const abs = Math.abs(offset);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${local}${offset < 0 ? "-" : "+"}${hh}:${mm}`;
}

/** "#A1B2C3": the first six hex of an id. The full id is the link target. */
export function shortId(id: string): string {
  return `#${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

/** A raw value nobody mapped yet, in sentence case; never blank. */
export function raw(v: unknown): string {
  const s = String(v ?? "").replace(/_/g, " ").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : word("monitor.label.unknown");
}
