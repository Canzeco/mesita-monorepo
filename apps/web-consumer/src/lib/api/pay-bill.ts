// Waiter-led pay, the guest's side (MESITA-4823). The guest shows one general
// QR; the waiter sends the bill; the guest's Pay and the waiter's Receive, in any
// order, close it (MESITA-4889). Every number
// is the server's: the screen never works one out.

import type { SupabaseClient } from "@supabase/supabase-js";
import { invokeEF } from "./_invoke";

export type BillState = "open" | "sent" | "accepted" | "confirming" | "paid" | "declined" | "cancelled" | "expired";

export type GuestBill = {
  id: string;
  state: BillState;
  version: number;
  currency: string;
  bill_cents: number | null;
  tip_cents: number;
  expires_at: string;
  attempt_id: string | null;
  tab_id: string | null;
  test_mode: boolean;
  /** The waiter already tapped Receive on this version (MESITA-4889). */
  waiter_ready?: boolean;
  /** MESITA-5274: a payment past the review cap; Mesita settles it by hand. */
  checking?: boolean;
  /** What the waiter said they took, even if the bill changed since. */
  took_cents?: number | null;
  /** MESITA-5271: the other phone is quiet on its turn; the poll ends the ticket at closes_in_s (about). */
  other_quiet?: { quiet_s: number; closes_in_s: number } | null;
  /** MESITA-5230: the side that left mid-handshake, so the bill ended. */
  left_by?: "guest" | "waiter" | null;
  /** MESITA-5236: the ticket's one clock, created + 10 minutes; never moves. */
  deadline_at?: string;
  /** MESITA-5236: who ended it: the guest's ✕, the waiter's ✕, or the clock. */
  ended_by?: "guest" | "waiter" | "timer" | null;
  /** MESITA-5236: the guest said "Not my bill". */
  not_mine?: boolean;
  place: { id: string; name: string | null; photo_url: string | null };
  quote: {
    credit_cents: number;
    outside_bill_cents: number;
    tip_cents: number;
    /** What the guest pays the place, outside Mesita: the rest plus the tip. */
    outside_cents: number;
    cashback_bps: number;
    cashback_cents: number;
    /** One bill's ceiling was reached. */
    cashback_capped?: boolean;
  } | null;
};

/** What the waiter is typing now (MESITA-4883): shown, never paid. */
export type BillTyping = {
  bill_cents: number;
  tip_cents: number;
  step: "bill" | "tip";
  /** MESITA-5290: scan + 10 min, the counter before the ticket opens. */
  deadline_at?: string | null;
};

export type PayCode = { url: string; expires_at: string };

export async function apiGetPayCode(
  client: SupabaseClient,
  args: { mint?: boolean; bill_id?: string; place_id?: string } = {},
): Promise<PayCodeRead> {
  return await invokeEF<PayCodeRead>(client, "consumer-pay-code-get", args);
}

/** One read of the QR and the ticket; `server_time` sets the clock's skew. */
export type PayCodeRead = {
  code: PayCode | null;
  bill: GuestBill | null;
  typing?: BillTyping | null;
  server_time?: string;
  /** MESITA-5762: a waiter's scan was refused in the last two minutes for the
   *  guest's hourly checkout limit, and no bill runs. */
  checkout_limit?: boolean;
};

export async function apiAnswerBill(
  client: SupabaseClient,
  args: { bill_id: string; action: "accept" | "decline" | "not_mine" | "cancel"; version?: number },
): Promise<{ outcome: string; attempt_id: string | null; tab_id: string | null; status: string | null }> {
  return await invokeEF(client, "consumer-bill-answer", args);
}

/** A bill that needs the guest: to answer, or to pay. */
export function billNeedsGuest(b: GuestBill | null): b is GuestBill {
  // A declined ticket is still running (MESITA-5236): the waiter fixes it.
  return !!b && (b.state === "sent" || b.state === "declined" || b.state === "accepted" || b.state === "confirming");
}

// THE TEN-MINUTE TICKET (MESITA-5236). The server's clock decides; these only
// say it. Pure.

/** Still running: the clock counts and a poll can end it. */
export function billIsLive(b: GuestBill | null): b is GuestBill {
  return !!b && (b.state === "open" || b.state === "sent" || b.state === "declined" || b.state === "accepted" || b.state === "confirming");
}

/** The guest's ✕ works: every live state but a payment going through. */
export function billCanCancel(b: GuestBill | null): b is GuestBill {
  return !!b && (b.state === "open" || b.state === "sent" || b.state === "declined" || b.state === "accepted");
}

/** Over unpaid: the server keeps returning it until the waiter sends a newer one. */
export function billEnded(b: GuestBill | null): b is GuestBill {
  return !!b && (b.state === "cancelled" || b.state === "expired");
}

/** The ended ticket's one line (D-A2). */
export function ticketEndedLine(b: Pick<GuestBill, "state" | "ended_by" | "left_by" | "not_mine">): string {
  if (b.ended_by === "guest") return "You cancelled";
  if (b.ended_by === "waiter") return "Your waiter cancelled";
  if (b.ended_by === "timer" || b.state === "expired") return "Time ran out";
  if (b.left_by === "waiter") return "Your waiter left";
  if (b.left_by === "guest") return "You left this screen";
  if (b.not_mine) return "Not your bill";
  return "This ticket was closed";
}

/** "Your waiter's phone isn't answering · closes in about 0:42" (MESITA-5271). */
export function quietLine(q: { closes_in_s: number } | null | undefined): string | null {
  if (!q) return null;
  const s = Math.max(q.closes_in_s, 0);
  return s === 0 ? "Your waiter's phone isn't answering · closing now" : `Your waiter's phone isn't answering · closes in about ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Every ticket's whole life, the server's TICKET_MIN (MESITA-5236). */
export const TICKET_MINUTES = 10;

/** One sentence on why a ticket ended unpaid (MESITA-5271), under the line. */
export function ticketEndedWhy(b: Pick<GuestBill, "state" | "ended_by" | "left_by" | "not_mine">): string {
  if (b.ended_by === "guest") return "You ended this checkout.";
  if (b.ended_by === "waiter") return "Your waiter ended this checkout.";
  if (b.ended_by === "timer" || b.state === "expired") return `A checkout has ${TICKET_MINUTES} minutes. This one ran out.`;
  if (b.left_by === "waiter") return "Your waiter's phone stopped answering, so the checkout closed.";
  if (b.left_by === "guest") return "Your phone stopped answering, so the checkout closed.";
  if (b.not_mine) return "You said this bill wasn't yours.";
  return "This checkout was closed.";
}

/** What the server's clock reads now: `skewMs` is server_time minus the
 *  device's clock at the read (C15). */
export function clockSkew(serverTime: string | undefined, readAtMs: number): number | null {
  const t = serverTime ? Date.parse(serverTime) : NaN;
  return Number.isFinite(t) ? t - readAtMs : null;
}

/** The ticket's small line (D-A1, D-A7, D-A4): "9:41 left"; under a minute
 *  on the Bill and Payment steps "0:45 left · pay before it ends" in amber;
 *  at 0 "Ending…" until the server answers, "Ending… check your connection"
 *  five seconds on. Never a local verdict. */
export function ticketClock(deadlineAt: string, skewMs: number, nowMs: number, state: BillState): { text: string; warn: boolean; ending: boolean } | null {
  const end = Date.parse(deadlineAt);
  if (!Number.isFinite(end)) return null;
  const leftMs = end - (nowMs + skewMs);
  if (leftMs <= 0) return { text: leftMs <= -5000 ? "Ending… check your connection" : "Ending…", warn: false, ending: true };
  const secs = Math.ceil(leftMs / 1000);
  const shown = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  const warn = secs < 60 && (state === "sent" || state === "accepted");
  return { text: warn ? `${shown} left · pay before it ends` : `${shown} left`, warn, ending: false };
}
