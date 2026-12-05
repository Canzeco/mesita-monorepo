// ONE GIFT, ONE PAGE (MESITA-4066). The rules the gift page, the Gifts row
// and a gift line's credit page share, kept React-free so tests pin them:
//
//   giftOfEntry   a gift_out / gift_in / gift_back ledger line → its gift in
//                 the wallet's `gifts`, by the gift_id the server sends on
//                 the line. Never paired by amount or order (the credit page
//                 did that until MESITA-4066 and could swap two same-amount
//                 gifts).
//   giftStatus    the gift's one status, from the ticket catalog
//                 (MESITA-5580): Sent · Received · Taken back. The gift has
//                 no words of its own any more.

import { giftTicketStatus } from "@mesita/place-profile/lib/ticket-catalog";

import type { GiftTicket, Wallet, WalletEntry } from "./api/wallet";
import { statusFrom, type TicketStatus } from "./ticket-status";
import { say } from "@/i18n/say";
import { dateTag } from "@/i18n/date-tag";

export const GIFT_KINDS = new Set(["gift_out", "gift_in", "gift_back"]);

/** THE GIFT TICKET'S STEPS (Pato, 2026-11-21, MESITA-4637: "TRY TO KEEP A
 *  SIMILAR STRUCTURE FOR A GIFT TICKET. 1. Send 2. Receive 3. Receipt"), as
 *  catalog keys: explanations, so they read in the guest's language
 *  ("Enviar", "Recibir", "Recibo"; MESITA-5953). */
export const GIFT_STEP_KEYS = ["tickets.gift.stepSend", "tickets.gift.stepReceive", "tickets.gift.stepReceipt"] as const;

export { dateTag };

/** A gift's date in the screen's language (MESITA-5951): "Sat, Dec 5",
 *  "sáb, 5 dic", "sáb., 5 de dez.", then the time in the same tag ("7:30 PM",
 *  "19:30"), as the phone's twin reads it. Empty for no date or one that does not parse, never "Invalid
 *  Date · NaN:NaN" (MESITA-5954), as the phone's twin. */
export function giftWhen(iso: string, lng: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const tag = dateTag(lng);
  const day = date.toLocaleDateString(tag, { weekday: "short", month: "short", day: "numeric" });
  const time = date.toLocaleTimeString(tag, { hour: "numeric", minute: "2-digit" });
  return `${day} · ${time}`;
}

/** The step a gift stands on: a waiting gift on Receive, a taken or taken
 *  back one on its Receipt. */
export function giftStep(g: Pick<GiftTicket, "status">): 2 | 3 {
  return g.status === "open" ? 2 : 3;
}

/** The gift a ledger line belongs to, when the wallet read holds it. Null for
 *  a line that is not a gift's, a line from a server before MESITA-4066 (no
 *  gift_id) and a gift past the read's cap. */
export function giftOfEntry(wallet: Pick<Wallet, "gifts">, e: Pick<WalletEntry, "kind" | "gift_id">): GiftTicket | null {
  if (!GIFT_KINDS.has(e.kind) || !e.gift_id) return null;
  return wallet.gifts?.find((g) => g.gift_id === e.gift_id) ?? null;
}

/** One gift by its id, else null. */
export function findGift(wallet: Pick<Wallet, "gifts">, giftId: string): GiftTicket | null {
  return wallet.gifts?.find((g) => g.gift_id === giftId) ?? null;
}

const MIN = 60_000;
const HOUR = 60 * MIN;

/** How long until `iso`: "5 min", "1 hr", "3 days", every unit from the
 *  catalog in `lng` ("1 h", "3 días" in Spanish; MESITA-5951). */
export function readyIn(iso: string, nowMs: number = Date.now(), lng?: string): string {
  const left = Math.max(Date.parse(iso) - nowMs, 0);
  if (left < HOUR) return say("tickets.minutes", { n: Math.max(Math.ceil(left / MIN), 1) }, lng);
  if (left < 48 * HOUR) return say("tickets.hours", { n: Math.round(left / HOUR) }, lng);
  return say("tickets.days", { n: Math.round(left / (24 * HOUR)) }, lng);
}

/** When the receiver's credit from this gift is still on hold, the moment it
 *  turns Available; else null. Only the receiver's own gift_in line says. */
export function giftHoldUntil(g: GiftTicket, nowMs: number = Date.now()): string | null {
  const at = g.entry?.kind === "gift_in" ? g.entry.available_at : null;
  return at && Date.parse(at) > nowMs ? at : null;
}

/** THE GIFT'S ONE STATUS, FROM THE CATALOG (MESITA-5580), on its row and
 *  its page: the server's `ticket_status`; an answer from before MESITA-5545
 *  is read by the catalog's mapper. Sent (amber) · Received (green) · Taken
 *  back (grey). A received gift whose credit is still on hold is Received:
 *  the hold is a fact on its line (giftHoldUntil), never a status. */
export function giftStatus(g: Pick<GiftTicket, "status" | "ticket_status">): TicketStatus<"gift"> {
  return statusFrom("gift", g.ticket_status, () => giftTicketStatus(g) ?? "sent");
}

/** The stored gift status a gift's ledger line implies, when the read holds
 *  no gift for it: credit that came in was claimed, credit that came back was
 *  taken back, credit that went out is still open. */
const LINE_AS_GIFT: Record<string, string> = { gift_in: "claimed", gift_back: "taken_back", gift_out: "open" };

/** A gift line's status on its credit page: its gift's, else the server's
 *  `ticket_status` on the line, else what the line's kind implies, read by
 *  the catalog's mapper. */
export function giftEntryStatus(
  wallet: Pick<Wallet, "gifts">,
  e: Pick<WalletEntry, "kind" | "gift_id" | "ticket_status">,
): TicketStatus<"gift"> {
  const gift = giftOfEntry(wallet, e);
  if (gift) return giftStatus(gift);
  return statusFrom("gift", e.ticket_status, () => giftTicketStatus({ status: LINE_AS_GIFT[e.kind] ?? "open" }) ?? "sent");
}
