// The guest's bill as consumer-pay-code-get answers it (docs/pay-bill). The
// server works out every amount and every state; the page only draws them.

export type Bill = {
  id: string;
  state: "open" | "sent" | "declined" | "accepted" | "confirming" | "paid" | "cancelled" | "expired";
  version: number;
  currency: string;
  bill_cents: number | null;
  tip_cents: number;
  deadline_at: string;
  test_mode: boolean;
  /** The guest said I paid and the waiter answered Not yet. */
  not_received: boolean;
  /** A payment Mesita settles by hand. */
  checking: boolean;
  tender: "credits" | "cash" | "card" | null;
  ended_by: "guest" | "waiter" | "timer" | null;
  left_by: "guest" | "waiter" | null;
  not_mine: boolean;
  cancel_reason: string | null;
  quote: { credit_cents: number; outside_cents: number } | null;
  place: { id: string; name: string | null };
};

export type PayCode = { url: string; expires_at: string };
/** `off`: this page may not make a QR here now. */
export type PayRead = { code: PayCode | null; bill: Bill | null; limited: boolean; off: boolean; server_time: string };
export type Credit = { currency: string; spendable_cents: number; pending_cents: number };
export type Here = { pay: boolean; credits: Credit[] };

/** What an answer came to: `code` is the server's refusal, and `lost` that no
 *  answer came, so the bill may have moved. */
export type Answered = { ok: true } | { ok: false; code: string | null; lost: boolean };

const LIVE: readonly Bill["state"][] = ["open", "sent", "declined", "accepted", "confirming"];
type In<S extends Bill["state"]> = Bill & { state: S };
export const isLive = (b: Bill | null): b is In<"open" | "sent" | "declined" | "accepted" | "confirming"> => b !== null && LIVE.includes(b.state);
export const isEnded = (b: Bill | null): b is In<"cancelled" | "expired"> => b !== null && (b.state === "cancelled" || b.state === "expired");

/** What the bill asks: the server's quote or, with the guest's credits switch
 *  off, the whole bill and tip. */
export function asked(bill: Bill, useCredits: boolean): { credit: number; outside: number } {
  if (!useCredits) return { credit: 0, outside: (bill.bill_cents ?? 0) + bill.tip_cents };
  return { credit: bill.quote?.credit_cents ?? 0, outside: bill.quote?.outside_cents ?? 0 };
}

/** The 10 minutes ran out after the guest saw the amount, and no card was
 *  charging: they may have paid at the table. */
export const maybePaid = (b: Bill): boolean =>
  (b.ended_by === "timer" || (b.state === "expired" && !b.ended_by && !b.left_by)) && b.version > 0 && b.tender !== "card";

/** `m:ss` left on the bill by the server's clock; null without a deadline. */
export function timeLeft(deadlineAt: string, skewMs: number, nowMs: number): string | null {
  const end = Date.parse(deadlineAt);
  if (!Number.isFinite(end)) return null;
  const s = Math.max(Math.ceil((end - nowMs - skewMs) / 1000), 0);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Under the shortest grace the server can hold (docs/pay-bill/live-screens.md):
 *  each read of a live bill is also the guest being here. */
export const LIVE_READ_MS = 5_000;
export const IDLE_READ_MS = 3_000;
/** A QR nobody scans stops asking after this. */
export const IDLE_FOR_MS = 10 * 60_000;
const REMINT_BEFORE_MS = 60_000;
const REMINT_MIN_MS = 15_000;

/** Whether this read should bring a new QR: never over a live bill. */
export function needsCode(s: { live: boolean; code: PayCode | null; skewMs: number; nowMs: number; mintedAt: number }): boolean {
  if (s.live || s.nowMs - s.mintedAt < REMINT_MIN_MS) return false;
  if (!s.code) return true;
  const ends = Date.parse(s.code.expires_at);
  return !Number.isFinite(ends) || ends - (s.nowMs + s.skewMs) <= REMINT_BEFORE_MS;
}
