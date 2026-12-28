import { dayYear } from "@/lib/clock";
import i18n from "@/lib/i18n/config";

import type { WalletEntry } from "./api";

// A CARD'S HISTORY: a ledger line's key, its page, and when it lands.

/** A credit line's key in a /tickets/credit link: its ledger id, else (an older
 *  server) its kind and millisecond. */
export function entryKeyOf(e: Pick<WalletEntry, "id" | "kind" | "at">): string {
  return e.id ? e.id : `${e.kind}.${Date.parse(e.at)}`;
}

/** The rows with a page of their own: a bill's receipt, a credit movement's
 *  ticket. */
export function entryPath(placeId: string, e: WalletEntry): string | null {
  if (e.kind === "spend") return e.payment_id ? `/tickets/receipt?id=${encodeURIComponent(e.payment_id)}` : null;
  if (e.gift_id && (e.kind === "gift_out" || e.kind === "gift_in" || e.kind === "gift_back")) return `/tickets/gift?id=${encodeURIComponent(e.gift_id)}`;
  if (["prepay", "voucher", "bonus"].includes(e.kind) || (e.kind === "reversal" && e.purchase_id)) {
    return `/tickets/credit?placeId=${encodeURIComponent(placeId)}&entry=${encodeURIComponent(entryKeyOf(e))}`;
  }
  return null;
}

/** "available in 25 min" for a pending entry, or "available soon", in the
 *  guest's language (MESITA-5954): "disponible en 25 min". */
export function availableIn(iso: string | null | undefined, now: number): string {
  if (!iso) return i18n.t("tickets.credit.availableSoon");
  const ms = Date.parse(iso) - now;
  if (!(ms > 0)) return i18n.t("tickets.credit.availableSoon");
  const min = Math.ceil(ms / 60_000);
  if (min < 60) return i18n.t("tickets.credit.availableIn", { time: `${min} min` });
  const h = Math.floor(min / 60);
  const m = min % 60;
  return i18n.t("tickets.credit.availableIn", { time: m ? `${h} h ${m} min` : `${h} h` });
}

/** The next credit to land (MESITA-6779): the pending entry that lands
 *  soonest, its amount and its time; null when none has a time still ahead. */
export function nextLanding(entries: Pick<WalletEntry, "pending" | "available_at" | "amount_cents">[], now: number): { cents: number; at: string } | null {
  let next: { cents: number; at: string } | null = null;
  for (const e of entries) {
    if (!e.pending || !e.available_at || e.amount_cents <= 0 || !(Date.parse(e.available_at) > now)) continue;
    if (!next || Date.parse(e.available_at) < Date.parse(next.at)) next = { cents: e.amount_cents, at: e.available_at };
  }
  return next;
}

/** EVERY CREDIT STILL TO LAND, the soonest first (MESITA-8095): one line each
 *  on a place's card in Mesita Mini. The same rule as nextLanding: pending, an
 *  amount, and a time still ahead. */
export function landings(entries: Pick<WalletEntry, "pending" | "available_at" | "amount_cents">[], now: number): { cents: number; at: string }[] {
  return entries
    .flatMap((e) => (e.pending && e.available_at && e.amount_cents > 0 && Date.parse(e.available_at) > now ? [{ cents: e.amount_cents, at: e.available_at }] : []))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** "48 min", "2 h 47 min": the time a credit still takes, to the minute. */
export function leftIn(iso: string, now: number): string {
  const min = Math.max(1, Math.ceil((Date.parse(iso) - now) / 60_000));
  if (min < 60) return `${min} min`;
  return min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`;
}

/** "2:41" under an hour, "2 h 41 min" from one: what a bonus pill counts. */
export function landsIn(iso: string, now: number): string {
  const sec = Math.max(0, Math.ceil((Date.parse(iso) - now) / 1000));
  if (sec < 3600) return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  const min = Math.ceil(sec / 60);
  return min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`;
}

export function entryDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : dayYear(d);
}
