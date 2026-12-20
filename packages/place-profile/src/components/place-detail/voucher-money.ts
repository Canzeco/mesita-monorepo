import { dateLocale, moneyLabel, timeOfDay } from "../../lib/money";
import type { VoucherCatalogLine } from "../../place-detail";

/** "MX$1,200" from cents: the one money format (moneyLabel, MESITA-5559).
 *  Formatting only, never arithmetic. */
export function pesos(cents: number, currency: string): string {
  return moneyLabel(cents, currency);
}

/** "Not read yet": a row's number before its catalog line arrives. */
export const UNREAD = "…";
/** The credit: the server's catalog line only (MESITA-5134). */
export function creditValue(line: VoucherCatalogLine | undefined, currency: string): string {
  return line ? pesos(line.credit_cents, currency) : UNREAD;
}
/** The pay button's two amounts (MESITA-5650): bare money from the catalog
 *  line, the same sums prepayRowWords writes into the row (price; price plus
 *  bonus), so the button and the row never show different money. No words
 *  are parsed: the verbs come from the guest's catalog (MESITA-5886). */
export function payGetAmounts(line: Pick<VoucherCatalogLine, "price_cents" | "bonus_cents">, currency: string): { pay: string; get: string } {
  return {
    pay: pesos(line.price_cents, currency),
    get: pesos(line.price_cents + Math.max(0, line.bonus_cents), currency),
  };
}
/** What a guest pays: the server's catalog line only (MESITA-5134). */
export function priceValue(line: VoucherCatalogLine | undefined, currency: string): string {
  return line ? pesos(line.price_cents, currency) : UNREAD;
}

/** A section title on the one-screen Offers page: the Panel heading's face,
 *  16px display, as the Reserve page. */
export const OFFERS_TITLE_CLASS = "text-foreground text-ds-callout leading-tight font-semibold tracking-tight";

/** A card: one hairline edge, white, rounded. */
export const CARD = "border-border bg-card rounded-ds-xl border";

/** "18:40", or "Tue 18:40" when it is not today (MESITA-4224): the one 24-hour
 *  clock (timeOfDay), in the place's `timeZone` when given, else the device's
 *  (MESITA-6154); the weekday reads in `locale` when given (MESITA-5954). */
export function readyClock(iso: string, now = new Date(), locale?: string | null, timeZone?: string | null): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const tag = dateLocale(locale);
  const zone = timeZone || undefined;
  const day = (d: Date) => {
    try {
      return d.toLocaleDateString("en-CA", { timeZone: zone });
    } catch {
      return d.toDateString();
    }
  };
  const time = timeOfDay(at, zone);
  if (day(at) === day(now)) return time;
  let weekday: string;
  try {
    weekday = at.toLocaleDateString(tag, { weekday: "short", timeZone: zone });
  } catch {
    weekday = at.toLocaleDateString(tag, { weekday: "short" });
  }
  return `${weekday} ${time}`;
}
