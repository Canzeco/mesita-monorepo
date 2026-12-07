/** Guest-facing currency when a place row doesn't stamp one. */
export const DEFAULT_CURRENCY = "MXN";

// ── Amounts a person types and reads (MESITA-3304) ──────────────────────────
// The guest app's Pay (mobile-consumer) and the proof page (web-service) share these, so
// the two screens never disagree on a peso. Typed amounts are read on the
// digits: no float ever touches a cent.

/** "1,234.50" as whole cents, or null (empty, zero, more than two decimals,
 *  anything not a number). */
export function readAmount(text: string): number | null {
  const clean = text.replace(/[,\s]/g, "");
  const m = /^(\d{1,7})(?:\.(\d{0,2}))?$/.exec(clean);
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return cents > 0 ? cents : null;
}

/** Whole cents as the amount field shows them: "1250" or "1250.50". */
export function amountText(cents: number): string {
  return (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);
}

/** The prefix each currency reads with. Dollars are "US$", never a bare
 *  "$", which reads as pesos in Mexico. Any other currency takes the en-US
 *  symbol, which already names it ("CA$", "€"). */
const PREFIX: Record<string, string> = { MXN: "MX$", USD: "US$" };

/** Stripe's zero-decimal currencies (MESITA-5889): no cents to show, and
 *  Stripe's `amount` is whole units. ISK and UGX are left out on purpose:
 *  Stripe's API still writes them as two-decimal amounts. Every amount Mesita
 *  holds is in hundredths even here (MESITA-3923: ¥1,000 is 100000), so the
 *  label divides by 100 for these too and only shows no cents; Stripe's
 *  whole units become hundredths at the boundary (fromStripeAmount). */
export const ZERO_DECIMAL_CURRENCIES: ReadonlySet<string> = new Set([
  "BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF",
]);
export function isZeroDecimalCurrency(currency: string | null | undefined): boolean {
  return ZERO_DECIMAL_CURRENCIES.has((currency ?? "").toUpperCase());
}

/** One amount's label in pieces (MESITA-5889): the sign, the currency's mark
 *  before the digits, the digits, and the mark after them (an unknown code:
 *  " ZZ"). moneyLabel joins them; a screen that sets the digits apart (the
 *  amount being typed, a price range, a sub-cent cost) takes the marks from
 *  here, so no caller cuts a symbol out of a label. `digits` fixes the
 *  decimals (a provider cost below a cent); by default a whole amount has
 *  none and an amount with cents has two. */
export type MoneyParts = { sign: "" | "-"; prefix: string; amount: string; suffix: string };
export function moneyParts(cents: number, currency: string, opts: { digits?: number } = {}): MoneyParts {
  const code = currency.toUpperCase();
  const c = opts.digits === undefined ? Math.round(cents) : cents;
  const digits = opts.digits ?? (isZeroDecimalCurrency(code) || c % 100 === 0 ? 0 : 2);
  const sign = c < 0 ? "-" : "";
  const value = Math.abs(c) / 100;
  const fraction = { minimumFractionDigits: digits, maximumFractionDigits: digits };
  try {
    // Own keys only (MESITA-5630): the code can come from outside (Twilio's
    // balance currency), and a plain lookup would find Object.prototype's.
    const prefix = Object.hasOwn(PREFIX, code) ? PREFIX[code] : undefined;
    if (prefix) return { sign, prefix, amount: new Intl.NumberFormat("en-US", fraction).format(value), suffix: "" };
    const parts = new Intl.NumberFormat("en-US", { style: "currency", currency: code, ...fraction }).formatToParts(value);
    const numeric = (t: string) => t === "integer" || t === "group" || t === "decimal" || t === "fraction";
    const first = parts.findIndex((p) => numeric(p.type));
    const last = parts.length - 1 - [...parts].reverse().findIndex((p) => numeric(p.type));
    const text = (xs: Intl.NumberFormatPart[]) => xs.map((p) => p.value).join("");
    return { sign, prefix: text(parts.slice(0, first)), amount: text(parts.slice(first, last + 1)), suffix: text(parts.slice(last + 1)) };
  } catch {
    return { sign, prefix: "", amount: value.toFixed(digits), suffix: ` ${code}` };
  }
}

/** THE ONE MONEY FORMAT (MESITA-5559, Genesis Rule 4): "MX$1,150",
 *  "MX$170.50", "US$29". The currency goes first, a whole amount has no
 *  cents, and an amount with cents shows both. Every amount a guest reads
 *  comes from here, so no screen shows a bare "$". Amounts are whole cents
 *  everywhere: a non-integer here is a bug upstream, so it is rounded to the
 *  cent rather than shown with stray digits. */
export function moneyLabel(cents: number, currency: string): string {
  const p = moneyParts(cents, currency);
  return `${p.sign}${p.prefix}${p.amount}${p.suffix}`;
}

/** What the one format writes before the digits: "MX$", "US$", "CA$", "€";
 *  "" for a code with no symbol of its own. For an amount still being typed
 *  and a price range, so neither builds its own "$". */
export function currencyPrefix(currency: string): string {
  return moneyParts(0, currency).prefix;
}

/** The tag a date is written in: `locale` when the runtime accepts it, else
 *  `fallback`, so a tag that is not BCP-47 reads English instead of throwing
 *  a RangeError (MESITA-5954). No locale, or "en", is the fallback. */
export function dateLocale(locale: string | null | undefined, fallback = "en-US"): string {
  if (!locale || locale === "en") return fallback;
  try {
    new Intl.DateTimeFormat(locale);
    return locale;
  } catch {
    return fallback;
  }
}

/** The device's local time, 24-hour: "12:04" today, "7 Nov · 12:04" on any
 *  other day. Both apps print "Paid · …" and "Seen · …" with it. The day reads
 *  in `locale` when given ("7 nov", "7 de nov."; MESITA-5954), English with
 *  none. */
export function clockTime(iso: string, now: Date = new Date(), locale?: string | null): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (sameDay) return hm;
  const day = d.toLocaleDateString(dateLocale(locale, "en-GB"), { day: "numeric", month: "short" });
  return `${day} · ${hm}`;
}

/** THE ONE CLOCK (MESITA-6154): a time of day, 24-hour, "18:40", in
 *  `timeZone` (an IANA name) or the device's when none is given or the name is
 *  not one the runtime knows. Fixed, not locale-driven, so a guest never reads
 *  "6:40 pm" on one screen and "18:40" on the next; every bonus, receipt,
 *  ticket and limit time goes through here. */
export function timeOfDay(at: Date | number | string, timeZone?: string | null): string {
  const d = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...(timeZone ? { timeZone } : {}) }).format(d);
  } catch {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
}
