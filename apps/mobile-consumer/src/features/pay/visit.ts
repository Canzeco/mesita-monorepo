/** Which Pay code screen is on, from the server's bill. The screen never works a total out. */

export type BillTyping = {
  billCents: number;
  tipCents: number;
  step: "bill" | "tip" | "code";
  /** MESITA-5290: scan + 10 min, the counter before the code opens the ticket. */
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
  place: { id: string | null; name: string | null; photo: string | null };
  quote: BillQuote | null;
};

export type CodePhase = "closed" | "writing" | "qr" | "over" | "declined" | "confirming" | "paid" | "accepted" | "sent";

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

/** The ended ticket's one line. */
export function endedLine(bill: Pick<GuestBill, "state" | "endedBy" | "leftBy" | "notMine">): string {
  if (bill.endedBy === "guest") return "You cancelled";
  if (bill.endedBy === "waiter") return "Your waiter cancelled";
  if (bill.endedBy === "timer" || bill.state === "expired") return "Time ran out";
  if (bill.leftBy === "waiter") return "Your waiter left";
  if (bill.leftBy === "guest") return "You left this screen";
  if (bill.notMine) return "Not your bill";
  return "This ticket was closed";
}

/** "Your waiter's phone isn't answering · closes in about 0:42" (MESITA-5271), the web's quietLine. */
export function quietLine(closesInS: number | null): string | null {
  if (closesInS === null) return null;
  const s = Math.max(closesInS, 0);
  return s === 0 ? "Your waiter's phone isn't answering · closing now" : `Your waiter's phone isn't answering · closes in about ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** One sentence on why a ticket ended unpaid (MESITA-5271), under the line. */
export function endedWhy(bill: Pick<GuestBill, "state" | "endedBy" | "leftBy" | "notMine">): string {
  if (bill.endedBy === "guest") return "You ended this checkout.";
  if (bill.endedBy === "waiter") return "Your waiter ended this checkout.";
  if (bill.endedBy === "timer" || bill.state === "expired") return `A checkout has ${TICKET_MINUTES} minutes. This one ran out.`;
  if (bill.leftBy === "waiter") return "Your waiter's phone stopped answering, so the checkout closed.";
  if (bill.leftBy === "guest") return "Your phone stopped answering, so the checkout closed.";
  if (bill.notMine) return "You said this bill wasn't yours.";
  return "This checkout was closed.";
}

/** The server's clock minus this phone's, at a read; null without one. */
export function clockSkew(serverTime: string | null, readAtMs: number): number | null {
  const t = serverTime ? Date.parse(serverTime) : NaN;
  return Number.isFinite(t) ? t - readAtMs : null;
}

/** The ticket's small line: "9:41 left"; under a minute on the Bill and
 *  Payment steps "0:45 left · pay before it ends" (amber); at 0 "Ending…"
 *  until the server answers, "Ending… check your connection" 5 s on. */
export function ticketClock(deadlineAt: string, skewMs: number, nowMs: number, state: string): { text: string; warn: boolean; ending: boolean } | null {
  const end = Date.parse(deadlineAt);
  if (!Number.isFinite(end)) return null;
  const leftMs = end - (nowMs + skewMs);
  if (leftMs <= 0) return { text: leftMs <= -5000 ? "Ending… check your connection" : "Ending…", warn: false, ending: true };
  const secs = Math.ceil(leftMs / 1000);
  const shown = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  const warn = secs < 60 && (state === "sent" || state === "accepted");
  return { text: warn ? `${shown} left · pay before it ends` : `${shown} left`, warn, ending: false };
}

export function codePhase(input: {
  closed: boolean;
  bill: GuestBill | null;
  typing: BillTyping | null;
  showQr: boolean;
  hideWriting: boolean;
}): CodePhase {
  const { bill, typing } = input;
  const rescan = input.showQr && bill?.state === "accepted";
  if (input.closed && !needsGuest(bill)) return "closed";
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
    return "Checking… Don't pay again. Ask your waiter if it went through.";
  }
  return "No connection. If it stays, pay normally: nothing was used.";
}

export function clock(expiresAt: string, now: number): string {
  const secs = Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000));
  if (!Number.isFinite(secs)) return "0:00";
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
}
