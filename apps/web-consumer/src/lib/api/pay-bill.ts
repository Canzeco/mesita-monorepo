// Waiter-led pay, the guest's side (MESITA-4823). The guest shows one general
// QR; the waiter sends the bill; the guest's Pay and the waiter's Receive, in any
// order, close it (MESITA-4889). Every number
// is the server's: the screen never works one out.

import type { SupabaseClient } from "@supabase/supabase-js";
import { visitCancelGuestSentence, visitCancelReason } from "@mesita/place-profile/lib/ticket-catalog";
import { say } from "@/i18n/say";
import { FUNCTION_REGION, invokeEF } from "./_invoke";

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
  /** MESITA-5702/5543: why a cancelled ticket ended, a VISIT_CANCEL_REASONS key. */
  cancel_reason?: string | null;
  /** MESITA-5740: the bill's public Realtime topic `bill:<key>` while it runs
   *  and the flag bill_realtime is on; null polls as before (MESITA-5780). */
  topic?: string | null;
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

/** THE AWAY READ (MESITA-5940): the screen is leaving (a locked phone,
 *  another app) with `billId` live. The server stamps the guest seen and
 *  excuses their silence for its lock allowance; it ends nothing.
 *  A `keepalive` fetch (MESITA-5949), as the waiter's awayBill: iOS Safari
 *  can drop a plain request from a page being hidden, and then the guest gets
 *  only the plain grace. supabase.functions.invoke has no keepalive, so this
 *  is the one call here that posts itself, with the session's own token.
 *  Fire and forget: no session or any failure is `away_until: null`. */
export async function apiPayAway(client: SupabaseClient, billId: string): Promise<{ away_until: string | null }> {
  try {
    const token = (await client.auth.getSession()).data.session?.access_token;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!token || !url) return { away_until: null };
    const res = await fetch(`${url}/functions/v1/consumer-pay-code-get?${new URLSearchParams({ forceFunctionRegion: FUNCTION_REGION })}`, {
      method: "POST",
      keepalive: true,
      headers: {
        "Content-Type": "application/json",
        apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ away: true, bill_id: billId }),
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; away_until?: unknown } | null;
    return { away_until: res.ok && data?.ok === true && typeof data.away_until === "string" ? data.away_until : null };
  } catch {
    return { away_until: null };
  }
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

/** WHAT A PENDING TICKET WAITS FOR, ONE LINE (MESITA-6053): the Wallet's
 *  Pending Tickets row and the banner on every other tab say the same. Sent:
 *  review it. Accepted: pay at the place, or "Pay MX$120" where the line
 *  carries the amount (`amount`, the quote's outside_cents already written).
 *  Declined: the waiter fixes it. Confirming: the payment is going through.
 *  Never "pay" on a ticket the guest cannot pay. `lng`: the screen's language. */
export function pendingTicketLine(state: BillState, lng?: string, amount?: string): string {
  if (state === "sent") return say("pay.pending.review", undefined, lng);
  if (state === "accepted") return amount ? say("pay.pending.payAmount", { amount }, lng) : say("pay.pending.atPlace", undefined, lng);
  if (state === "confirming") return say("pay.pending.confirming", undefined, lng);
  return say("pay.pending.waitingWaiter", undefined, lng);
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

/** THE RED SCREEN'S REASON (MESITA-5780): the stored `cancel_reason` in the
 *  guest's words (the catalog's VISIT_CANCEL_GUEST, MESITA-5642), English or
 *  Spanish by the app's language. A read without one is derived from who
 *  ended it, the way the catalog does. Every sentence says nothing was paid. */
export function ticketEndedSentence(
  b: Pick<GuestBill, "state" | "ended_by" | "left_by" | "not_mine" | "cancel_reason">,
  language: string | null | undefined,
): string {
  const reason = visitCancelReason({ status: b.state, ended_by: b.ended_by, left_by: b.left_by, not_mine: b.not_mine, cancel_reason: b.cancel_reason });
  return visitCancelGuestSentence(reason, b.state, language);
}

/** The server's countdown while the other side is away, `m:ss`, counted down
 *  from the read (`readAtMs`) to now; null with none. */
export function awayCountdown(q: { closes_in_s: number } | null | undefined, readAtMs: number, nowMs: number): string | null {
  if (!q) return null;
  const s = Math.max(q.closes_in_s - Math.floor(Math.max(nowMs - readAtMs, 0) / 1000), 0);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "Your waiter's phone isn't answering · closes in about 0:42" (MESITA-5271). */
export function quietLine(q: { closes_in_s: number } | null | undefined, lng?: string): string | null {
  if (!q) return null;
  const s = Math.max(q.closes_in_s, 0);
  return s === 0 ? say("pay.code.quietNow", undefined, lng) : say("pay.code.quietIn", { time: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` }, lng);
}

/** Every ticket's whole life, the server's TICKET_MIN (MESITA-5236). */
export const TICKET_MINUTES = 10;

/** What the server's clock reads now: `skewMs` is server_time minus the
 *  device's clock at the read (C15). */
export function clockSkew(serverTime: string | undefined, readAtMs: number): number | null {
  const t = serverTime ? Date.parse(serverTime) : NaN;
  return Number.isFinite(t) ? t - readAtMs : null;
}

/** The ticket's small line (D-A1, D-A7, D-A4): "9:41 left"; under a minute
 *  on the Bill and Payment steps "0:45 left · pay before it ends" in amber;
 *  at 0 "Ending…" until the server answers, "Ending… check your connection"
 *  five seconds on. Never a local verdict. `lng`: the screen's language
 *  (MESITA-5937). */
export function ticketClock(deadlineAt: string, skewMs: number, nowMs: number, state: BillState, lng?: string): { text: string; warn: boolean; ending: boolean } | null {
  const end = Date.parse(deadlineAt);
  if (!Number.isFinite(end)) return null;
  const leftMs = end - (nowMs + skewMs);
  if (leftMs <= 0) return { text: say(leftMs <= -5000 ? "pay.code.clockLate" : "pay.code.clockEnding", undefined, lng), warn: false, ending: true };
  const secs = Math.ceil(leftMs / 1000);
  const shown = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  const warn = secs < 60 && (state === "sent" || state === "accepted");
  return { text: say(warn ? "pay.code.clockWarn" : "pay.code.clockLeft", { time: shown }, lng), warn, ending: false };
}
