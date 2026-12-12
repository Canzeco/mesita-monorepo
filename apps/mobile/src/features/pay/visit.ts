/** Which Pay code screen is on, from the server's bill. The screen never works a total out. */

import { visitCancelGuestSentence, visitCancelReason } from "@/generated/shared/lib/ticket-catalog";
import i18n from "@/lib/i18n/config";

export type BillTyping = {
  billCents: number;
  tipCents: number;
  step: "bill" | "tip";
  /** MESITA-5290: scan + 10 min, the counter before the ticket opens. */
  deadlineAt: string | null;
};

export type BillQuote = {
  outsideCents: number;
  creditCents: number;
  cashbackBps: number;
  cashbackCents: number;
  cashbackCapped?: boolean;
};

export type GuestBill = {
  id: string;
  state: string;
  version: number;
  currency: string;
  billCents: number | null;
  tipCents: number;
  expiresAt: string;
  attemptId: string | null;
  waiterReady: boolean;
  /** MESITA-5274: a payment past the review cap; Mesita settles it by hand. */
  checking: boolean;
  tookCents: number | null;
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
  /** MESITA-6656: on the Payment step, the place takes Pay by card now. */
  cardPay: boolean;
  /** The place's Stripe test mode: no real money moves. */
  testMode: boolean;
  /** How the guest paid (MESITA-6653): credits, cash at the table, or card. */
  tender: "credits" | "card" | "cash" | null;
  place: { id: string | null; name: string | null; photo: string | null };
  quote: BillQuote | null;
};

export type CodePhase = "writing" | "qr" | "over" | "declined" | "confirming" | "paid" | "accepted" | "sent";

export function needsGuest(bill: GuestBill | null): bill is GuestBill {
  return !!bill && (bill.state === "sent" || bill.state === "accepted" || bill.state === "confirming");
}

// THE TEN-MINUTE TICKET (MESITA-5236), the web's pay-bill.ts helpers.

/** Every ticket's whole life, the server's TICKET_MIN. */
export const TICKET_MINUTES = 10;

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

/** THE RED SCREEN'S REASON (MESITA-5780), the web's ticketEndedSentence: the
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

/** "Your waiter's phone isn't answering · closes in about 0:42" (MESITA-5271), the web's quietLine. */
export function quietLine(closesInS: number | null): string | null {
  if (closesInS === null) return null;
  const s = Math.max(closesInS, 0);
  return s === 0 ? i18n.t("pay.code.quietNow") : i18n.t("pay.code.quietIn", { time: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` });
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
  const warn = secs < 60 && (state === "sent" || state === "accepted");
  return { text: i18n.t(warn ? "pay.code.clockWarn" : "pay.code.clockLeft", { time: shown }), time: shown, warn, ending: false };
}

export function codePhase(input: {
  bill: GuestBill | null;
  typing: BillTyping | null;
  showQr: boolean;
  hideWriting: boolean;
}): CodePhase {
  const { bill, typing } = input;
  const rescan = input.showQr && bill?.state === "accepted";
  const writing = !rescan && (!bill || bill.state === "open") && !input.hideWriting && typing !== null;
  if (writing) return "writing";
  if (!bill || bill.state === "open" || rescan) return "qr";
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

export function connectionLine(bill: GuestBill | null): string {
  if (bill?.state === "accepted" || bill?.state === "confirming" || bill?.waiterReady) {
    return i18n.t("pay.code.offlineHeld");
  }
  return i18n.t("pay.code.offline");
}

export function clock(expiresAt: string, now: number): string {
  const secs = Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000));
  if (!Number.isFinite(secs)) return "0:00";
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
}
