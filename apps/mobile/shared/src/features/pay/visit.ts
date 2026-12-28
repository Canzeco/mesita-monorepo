/** Which Pay code screen is on, from the server's bill. The screen never works a total out. */

import { visitCancelGuestSentence, visitCancelReason } from "@/generated/shared/lib/ticket-catalog";
import i18n from "@/lib/i18n/config";

import type { WentToTable } from "./credits-off";

export type BillTyping = {
  billCents: number;
  tipCents: number;
  step: "bill" | "tip";
  /** MESITA-5290: scan + 10 min, the counter before the ticket opens. */
  deadlineAt: string | null;
};

type BillQuote = {
  outsideCents: number;
  creditCents: number;
};

export type GuestBill = {
  id: string;
  state: string;
  version: number;
  currency: string;
  billCents: number | null;
  tipCents: number;
  attemptId: string | null;
  /** MESITA-5274: a payment past the review cap; Mesita settles it by hand. */
  checking: boolean;
  /** MESITA-7096: the guest said they paid at the table and the waiter
   *  answered "Not yet"; the bill is back in the guest's hands. */
  notReceived: boolean;
  /** MESITA-5271: seconds until a quiet waiter's phone ends the ticket (about); null while it answers. */
  otherQuietS: number | null;
  /** MESITA-5230: the side that left mid-handshake. */
  leftBy: "guest" | "waiter" | null;
  /** MESITA-5236: the ticket's one clock (created + 10 min), and who ended it. */
  deadlineAt: string;
  endedBy: "guest" | "waiter" | "timer" | null;
  notMine: boolean;
  /** MESITA-5702/5543: why a cancelled ticket ended, a VISIT_CANCEL_REASONS key. */
  cancelReason: string | null;
  /** MESITA-5740: the bill's public Realtime topic while it runs and the flag
   *  is on, else null; the screen joins it (MESITA-5939). */
  topic: string | null;
  /** The place's Stripe test mode: no real money moves. */
  testMode: boolean;
  /** How the guest paid (MESITA-6653): credits, or outside Mesita at the table. */
  tender: "credits" | "cash" | null;
  /** When it was paid, the receipt's date. */
  paidAt: string | null;
  place: { id: string | null; name: string | null; photo: string | null };
  quote: BillQuote | null;
};

type CodePhase = "writing" | "qr" | "over" | "declined" | "confirming" | "paid" | "accepted" | "sent";

export function needsGuest(bill: GuestBill | null): bill is GuestBill {
  return !!bill && (bill.state === "sent" || bill.state === "accepted" || bill.state === "confirming");
}

// THE TEN-MINUTE TICKET (MESITA-5236).

/** Still running: the clock counts and a poll can end it. */
export function isLive(bill: GuestBill | null): bill is GuestBill {
  return !!bill && (bill.state === "open" || bill.state === "sent" || bill.state === "declined" || bill.state === "accepted" || bill.state === "confirming");
}

/** The guest's ✕ works: every live state but a payment going through. */
export function canCancel(bill: GuestBill | null): bill is GuestBill {
  return !!bill && (bill.state === "open" || bill.state === "sent" || bill.state === "declined" || bill.state === "accepted");
}

/** Over unpaid: the server keeps returning it until the waiter sends a newer one. */
export function isEnded(bill: GuestBill | null): bill is GuestBill {
  return !!bill && (bill.state === "cancelled" || bill.state === "expired");
}

/** THE RED SCREEN'S REASON (MESITA-5780): the
 *  stored reason in the guest's words (VISIT_CANCEL_GUEST), English or
 *  Spanish; a read without one is derived from who ended it. */
export function endedSentence(bill: Pick<GuestBill, "state" | "endedBy" | "leftBy" | "notMine" | "cancelReason">, language: string | null | undefined): string {
  const reason = visitCancelReason({ status: bill.state, ended_by: bill.endedBy, left_by: bill.leftBy, not_mine: bill.notMine, cancel_reason: bill.cancelReason });
  return visitCancelGuestSentence(reason, bill.state, language);
}

/** The server's countdown while the waiter is away (`other_quiet`), `m:ss`,
 *  counted down from the read to now; null with none (MESITA-5780). */
export function awayCountdown(closesInS: number | null, readAtMs: number, nowMs: number): string | null {
  if (closesInS === null) return null;
  const s = Math.max(closesInS - Math.floor(Math.max(nowMs - readAtMs, 0) / 1000), 0);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** WHAT THIS BILL ASKS, WITH OR WITHOUT THE CREDITS (MESITA-7096): the
 *  server's quote, or, with "Use my credits" off, the whole bill and tip. */
export function quoteWith(bill: GuestBill, useCredits: boolean): GuestBill {
  if (useCredits || !bill.quote || bill.quote.creditCents === 0) return bill;
  return { ...bill, quote: { ...bill.quote, creditCents: 0, outsideCents: (bill.billCents ?? 0) + bill.tipCents } };
}

/** The clock ended it: the server's word, or an expired bill nobody ended. */
export function ranOut(bill: GuestBill): boolean {
  return bill.endedBy === "timer" || (bill.state === "expired" && !bill.endedBy && !bill.leftBy);
}

/** THE 10 MINUTES RAN OUT ON A BILL PAID AT THE TABLE, OR MAYBE (MESITA-7096):
 *  the guest saw the amount, so the ended screen says what to do with money already handed over. */
export function maybePaidAtTable(bill: GuestBill): boolean {
  return ranOut(bill) && bill.version > 0;
}

/** The server's clock minus this phone's, at a read; null without one. */
export function clockSkew(serverTime: string | null, readAtMs: number): number | null {
  const t = serverTime ? Date.parse(serverTime) : NaN;
  return Number.isFinite(t) ? t - readAtMs : null;
}

/** The ticket's clock: `time` in the header, `text` in words: "9:41 left"; under a minute on the Bill and
 *  Payment steps "0:45 left · pay before it ends" (amber); at 0 "Ending…"
 *  until the server answers, "Ending… check your connection" 5 s on. */
export function ticketClock(deadlineAt: string, skewMs: number, nowMs: number, state: string): { text: string; time: string; warn: boolean; ending: boolean } | null {
  const end = Date.parse(deadlineAt);
  if (!Number.isFinite(end)) return null;
  const leftMs = end - (nowMs + skewMs);
  if (leftMs <= 0) return { text: leftMs <= -5000 ? i18n.t("pay.code.clockLate") : i18n.t("pay.code.clockEnding"), time: "0:00", warn: false, ending: true };
  const secs = Math.ceil(leftMs / 1000);
  const shown = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  const warn = secs < 60 && state === "sent";
  return { text: i18n.t(warn ? "pay.code.clockWarn" : "pay.code.clockLeft", { time: shown }), time: shown, warn, ending: false };
}

export function codePhase(input: {
  bill: GuestBill | null;
  typing: BillTyping | null;
  /** "Show my QR", tapped over the waiter's digits. */
  hideWriting: boolean;
}): CodePhase {
  const { bill, typing } = input;
  // From the scan on, the guest watches the amount arrive.
  if (!bill || bill.state === "open") return (bill || typing) && !input.hideWriting ? "writing" : "qr";
  // Declined is live (MESITA-5236): the guest waits for the waiter's fix.
  if (bill.state === "declined") return "declined";
  if (bill.state === "cancelled" || bill.state === "expired" || !bill.quote) return "over";
  if (bill.state === "confirming") return "confirming";
  if (bill.state === "paid") return "paid";
  if (bill.state === "accepted") return "accepted";
  return "sent";
}

/** A failed re-read hides the payable total. It does not answer the bill. */
export function hidePayable(misses: number): boolean {
  return misses >= 2;
}

/** THE AMOUNT THE GUEST GAVE THEIR WAITER STANDS (MESITA-8096): the same bill
 *  with the credits it took when they went to the table. Credits that land
 *  meanwhile stay in the wallet. Null once the waiter changed the total or
 *  the credits fell: that is another bill to pay. */
export function atTheTable(bill: GuestBill | null, went: WentToTable | null): GuestBill | null {
  if (!bill?.quote || !went || bill.state !== "sent" || bill.id !== went.billId) return null;
  if ((bill.billCents ?? 0) + bill.tipCents !== went.total || bill.quote.creditCents < went.credits) return null;
  return { ...bill, quote: { ...bill.quote, creditCents: went.credits, outsideCents: bill.quote.outsideCents + bill.quote.creditCents - went.credits } };
}

/** `unanswered`: the guest's Pay was sent and its answer lost. `atTable`: they
 *  are paying their waiter, or already did. */
export function connectionLine(bill: GuestBill | null, unanswered = false, atTable = false): string {
  // A payment already given, or maybe: paying again is the harm.
  if (unanswered || bill?.state === "accepted" || bill?.state === "confirming") {
    return i18n.t("pay.code.offlineHeld");
  }
  return i18n.t(atTable ? "pay.code.offlineTable" : "pay.code.offline");
}
