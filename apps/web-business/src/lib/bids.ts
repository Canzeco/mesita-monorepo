// Monitor › Bids' formatters (MESITA-6544). Display only: every amount is
// the server's (business-bid-list: place_cents, give_cents, credit_cents…);
// nothing here adds, rounds or splits money. The pie's arcs are drawing
// widths only. Client-safe.

import { ticketStatus, type StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import type { BidGuest, BidStatus, PlaceBid } from "@/lib/business-api";

/** business-bid-list answers no timezone, so a bid's time reads in
 *  Mexico City's (the place's own, for every place in pesos; a place in
 *  dollars reads its bids' times there too, MESITA-6773). */
export const BID_TIMEZONE = "America/Mexico_City";

/** How often the open Bids page reads the live list, and the menu badge. */
export const BIDS_PAGE_POLL_MS = 5_000;
export const BIDS_BADGE_POLL_MS = 30_000;

/** "70.42%" from basis points. */
export function pctLabel(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`;
}

/** "12:05": minutes and seconds left. */
export function clockLabel(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;
}

/** Seconds left now, counted down from the server's `seconds_left` at the
 *  moment it was read (the browser's clock both times). */
export function secondsLeftNow(bid: Pick<PlaceBid, "status" | "seconds_left">, readAt: number, nowMs: number): number {
  if (bid.status !== "live") return 0;
  return Math.max(0, bid.seconds_left - Math.max(0, nowMs - readAt) / 1000);
}

/** The guest's name as a place reads it: "Ana G." or "Private guest". */
export function guestName(g: BidGuest): string {
  return g.private ? g.label : g.name;
}

/** The first name alone, for "Accept Ana's bid?" and "Bid from Ana". */
export function guestFirst(g: BidGuest): string {
  return g.private ? g.label : (g.name.split(" ")[0] ?? g.name);
}

/** A bid's status box: the catalog's word and colour. A live bid whose time
 *  ran out on this screen reads Expired before the server says so. */
export function bidBox(status: BidStatus | null, secondsLeft: number | null = null): { key: BidStatus; label: string; color: StatusColor } | null {
  if (!status) return null;
  const key: BidStatus = status === "live" && secondsLeft !== null && secondsLeft <= 0 ? "expired" : status;
  const s = ticketStatus("bid", key);
  return s ? { key, label: s.label, color: s.color } : null;
}

/** The pie's two arcs as fractions of the credit: green, the cash the place
 *  gets; red, the rest of the credit it gives. */
export function pieFractions(placeCents: number, creditCents: number): { cash: number; credit: number } {
  if (creditCents <= 0) return { cash: 0, credit: 0 };
  const cash = Math.min(1, Math.max(0, placeCents / creditCents));
  return { cash, credit: 1 - cash };
}

/** MX$1,704. */
export function bidMoney(cents: number, currency: string): string {
  return moneyLabel(cents, currency.toUpperCase());
}

/** "3 hours" from now until `iso`, rounded up to the hour; "a moment" when
 *  it already passed. */
export function hoursUntil(iso: string | null, nowMs: number): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - nowMs;
  return Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 3600_000)) : null;
}
