// Waiter-led pay (MESITA-4823). The guest shows one general QR;
// the waiter scans it on service.mesita.ai, types the bill and
// the tip and sends. CREDITS OR OUTSIDE (MESITA-7096, MESITA-8096): credit that
// covers it all pays the bill with the guest's one tap. What it leaves is paid
// outside Mesita, cash or the place's own terminal, in order: the guest's "I paid", then the waiter's "I
// received", which spends the credit, or "Not yet", which gives it back.
//
//   consumer-pay-code-get  pay_code_set         the QR, and the guest's poll
//   consumer-bill-answer   pay_bill_accept | pay_bill_decline | cancel
//   service-sign-in          pay_code_place       the scan: the QR's place, no code (MESITA-5464)
//   service-bill-open        pay_bill_open        the scan
//   service-bill-send        pay_bill_send        the bill, or an edit
//   service-bill-get         reads                the waiter's poll
//   service-bill-close       receive | not_yet | cancel
//
// TEN MINUTES (MESITA-5236): a ticket ends at deadline_at (created + 10 min),
// never moved. Every bad ending goes through endTicket → pay_bill_end:
//
//   open ─send─▶ sent ─Pay─▶ accepted ─Receive─▶ paid
//    │  ◀─fix──  │ ⇅ declined     │       (credit alone: straight to paid)
//    │           │ ◀───Not yet────│
//    └───────────┴───────────────┴──▶ ended { guest ✕ | waiter ✕ | timer | left:<side> }
//
//   open / sent / declined  one locked update: status cancelled + ended_by
//   accepted                one locked update too: its payment row fails (the
//                           held credit is free), status cancelled or expired
//   confirming              never ended: a payment going through finishes
//
// ONE ROW (MESITA-5452): pay_bills is the bill from open to paid or ended,
// its payment included (tender, credit, cash, paid_at); a visit is a paid
// bill. Its money row is the wallet_payments row with its bill_id.
// The waiter reads the guest's first name and, from the moment the bill is
// sent, what to collect and the credits this bill uses. Never the cashback.
//
// THE MODULES (MESITA-7045): this file keeps the row, its state and its reads;
// pay-bill-view.ts (both screens' reads), pay-bill-quiet.ts (a quiet side),
// pay-bill-end.ts (endTicket), pay-bill-sweep.ts (the cron's sweeps),
// pay-bill-staff.ts (the waiter's side), pay-bill-input.ts (keys, bodies) and
// pay-bill-refusals.ts (the gate, the refusal table) hold the rest.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type TicketStatusKey, visitCancelReason, type VisitCancelReason, visitTicketStatus } from "../tickets/catalog.ts";
import { flagOn } from "../core/flags.ts";
import { billTopic } from "../core/realtime.ts";


/** A ticket's whole life (MESITA-5236). */
export const TICKET_MIN = 10;

type BillStatus = "open" | "sent" | "accepted" | "declined" | "paid" | "cancelled" | "expired";
/** What both screens read. */
export type BillState = "open" | "sent" | "accepted" | "confirming" | "paid" | "declined" | "cancelled" | "expired";

export type BillQuote = {
  line: string;
  credit_cents: number;
  outside_bill_cents: number;
  tip_cents: number;
  outside_cents: number;
  cashback_bps: number;
  cashback_cents: number;
  /** The bill reached the ceiling (MESITA-4831). */
  cashback_capped?: boolean;
};

export type BillRow = {
  id: string;
  consumer_id: string;
  place_id: string;
  livemode: boolean;
  currency: string;
  status: BillStatus;
  version: number;
  bill_cents: number | null;
  tip_cents: number;
  quote: BillQuote | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
  /** MESITA-7096: the waiter tapped "Not yet" on the guest's "I paid". */
  not_received_at?: string | null;
  /** MESITA-5230: the side that went silent mid-handshake, so it ended. */
  left_by: "guest" | "waiter" | null;
  /** MESITA-5236: the ticket's one clock, created + 10 minutes. */
  deadline_at: string;
  /** MESITA-5236: who ended a bad ticket; null with left_by for a silent side,
   *  both null on a cancelled row for a wrong-code closure. */
  ended_by: EndedBy | null;
  not_mine: boolean;
  /** MESITA-5230: each side's last read (stamped at most every 5 s, MESITA-5823). */
  guest_seen_at?: string | null;
  waiter_seen_at?: string | null;
  /** MESITA-5940: each side's lock allowance (pay_bill_away): its silence
   *  counts from no earlier than this. */
  guest_away_until?: string | null;
  waiter_away_until?: string | null;
  // ── The payment (MESITA-5452), from the guest's Pay on ──
  tender: "credits" | "card" | "cash" | null;
  credit_cents: number | null;
  /** What the guest pays outside, the tip included. */
  cash_cents: number | null;
  card_cents: number | null;
  held_at: string | null;
  /** The waiter's Receive claimed it: a payment is going through. */
  charging_at: string | null;
  paid_at: string | null;
  needs_review_at: string | null;
  ending_at: string | null;
  end_reason: "declined" | "rejected" | "expired" | "cancelled" | null;
  ticket: string | null;
  /** MESITA-5702: why a cancelled or expired bill ended (a VISIT_CANCEL_REASONS
   *  key), written by pay_bill_end; null while the bill runs. */
  cancel_reason?: string | null;
};

export type EndedBy = "guest" | "waiter" | "timer";
/** Who ends a ticket through endTicket. */
export type EndBy = EndedBy | "left:guest" | "left:waiter";

export const BILL_COLUMNS =
  "id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote, expires_at, created_at, updated_at, not_received_at, left_by, deadline_at, ended_by, not_mine, guest_seen_at, waiter_seen_at, guest_away_until, waiter_away_until, tender, credit_cents, cash_cents, card_cents, held_at, charging_at, paid_at, needs_review_at, ending_at, end_reason, ticket, cancel_reason";

type StateFacts = Pick<BillRow, "status" | "deadline_at"> &
  Partial<Pick<BillRow, "ended_by" | "left_by" | "not_mine" | "charging_at" | "ending_at" | "paid_at" | "end_reason" | "cancel_reason">>;

/** One truth, the bill row. A ticket past its clock reads `expired` ("Time
 *  ran out") even before the poll or the cron writes it; a ticket the timer
 *  ended reads `expired` too. Pure. */
export function billState(b: StateFacts, nowMs: number): BillState {
  const late = Date.parse(b.deadline_at) <= nowMs;
  if (b.status === "paid") return "paid";
  if (b.status === "accepted") {
    if (b.charging_at) return "confirming";
    if (b.ended_by === "timer") return "expired";
    if (b.ended_by || b.left_by || b.ending_at) return "cancelled";
    return late ? "expired" : "accepted";
  }
  if (b.ended_by === "timer") return "expired";
  if (b.ended_by || b.left_by || b.not_mine) return b.status === "expired" ? "expired" : "cancelled";
  if (b.status === "open" || b.status === "sent" || b.status === "declined") return late ? "expired" : b.status;
  return b.status;
}

/** Still running: either side may act, the clock counts. Pure. */
export function isLive(state: BillState): boolean {
  return state === "open" || state === "sent" || state === "declined" || state === "accepted" || state === "confirming";
}

/** The bill as a ticket of the catalog (MESITA-5538): its one status and,
 *  on a Cancelled one, why. Every bill read carries these two (MESITA-5543). */
export type BillTicket = { ticket_status: TicketStatusKey<"visit">; cancel_reason: VisitCancelReason | null };

/** THE ONE PLACE a bill becomes a catalog status (MESITA-5543): billState()
 *  read by the catalog's own mappers, so a ticket past its clock is Cancelled
 *  (Timed out) before any sweep writes it, as `state` already says. A payment
 *  going through (confirming) is an accepted bill. Pure. */
export function billTicket(b: StateFacts, nowMs: number): BillTicket {
  const state = billState(b, nowMs);
  const facts = {
    status: state === "confirming" ? "accepted" : state,
    ended_by: b.ended_by,
    left_by: b.left_by,
    not_mine: b.not_mine,
    // MESITA-5702: the reason the bill stored wins over the derived one.
    cancel_reason: b.cancel_reason,
  };
  const ticket_status = visitTicketStatus(facts);
  if (!ticket_status) throw new Error(`bill_ticket: no catalog status for ${state}`);
  return { ticket_status, cancel_reason: visitCancelReason(facts) };
}

// ── The database ────────────────────────────────────────────────────────────

export async function readBill(admin: SupabaseClient, id: string): Promise<BillRow | null> {
  const { data, error } = await admin.from("pay_bills").select(BILL_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`pay_bills_read: ${error.message}`);
  return (data as BillRow | null) ?? null;
}

/**
 * The bill's Realtime topic, `bill:<channel_key>` (MESITA-5740), for the two
 * live doors only: consumer-pay-code-get (the bill's guest) and
 * service-bill-get (the waiter holding the place's scan). Null while the flag
 * `bill_realtime` is off, once the bill is over, or when the read fails: the
 * screens then run on their 5 s read alone (MESITA-5824), so a failure here
 * never fails the read.
 * channel_key is never in BILL_COLUMNS: no other read can carry it out.
 */
export async function liveBillTopic(admin: SupabaseClient, b: Pick<BillRow, "id"> & StateFacts, nowMs: number): Promise<string | null> {
  if (!isLive(billState(b, nowMs))) return null;
  try {
    if (!(await flagOn(admin, "bill_realtime"))) return null;
    const { data, error } = await admin.from("pay_bills").select("channel_key").eq("id", b.id).maybeSingle();
    if (error) throw new Error(error.message);
    return billTopic((data as { channel_key?: unknown } | null)?.channel_key);
  } catch (e) {
    console.error("[pay-bill] bill topic not read; the screens read every 5 s:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** The bill a guest's screen should show: the newest that is not over. */
export async function readGuestActiveBill(
  admin: SupabaseClient,
  consumerId: string,
  livemode: boolean,
  nowMs: number,
): Promise<BillRow | null> {
  const { data, error } = await admin.from("pay_bills").select(BILL_COLUMNS)
    .eq("consumer_id", consumerId).eq("livemode", livemode)
    .in("status", ["open", "sent", "declined", "accepted"])
    .gte("updated_at", new Date(nowMs - 2 * 60 * 60_000).toISOString())
    .order("updated_at", { ascending: false }).limit(10);
  if (error) throw new Error(`pay_bills_active: ${error.message}`);
  let typing: BillRow | null = null;
  for (const bill of (data ?? []) as BillRow[]) {
    const s = billState(bill, nowMs);
    if (s === "sent" || s === "accepted" || s === "confirming" || s === "declined") return bill;
    if (s === "open") typing ??= bill;
  }
  return typing;
}

// ── A dropped handshake (MESITA-5230) ───────────────────────────────────────
// Each poll stamps its side; a bill whose other side has been silent on its
// turn for its grace ends. THE GRACE IS CONFIGURATION (MESITA-5715): the two
// numbers saved on Admin › Pricing, read once per request by readPayBillGrace
// (money-config.ts) and handed down to the functions that judge a silence
// (pay-bill-quiet.ts, pay-bill-end.ts, pay-bill-sweep.ts, pay-bill-view.ts).
// The constants are the defaults that reader falls back to, re-exported from
// this file.
export { GONE_SECONDS, GUEST_GONE_SECONDS } from "../wallet/money-config.ts";

/** MESITA-5422: credit that lands while a bill waits (a Prepay bought from
 *  the bill's box) re-prices the guest's live, sent bill at that place at
 *  once (pay_bill_requote, the same quote pay_bill_accept takes), so both
 *  screens show what is left and the guest's first Pay goes through.
 *  Best-effort: a failure is logged and the next tap re-quotes anyway. */
export async function requoteLiveBill(admin: SupabaseClient, consumerId: string, placeId: string): Promise<number> {
  const { data, error } = await admin.rpc("pay_bill_requote", { p_consumer_id: consumerId, p_place_id: placeId });
  if (error) {
    console.error("[pay-bill] requote", JSON.stringify({ consumer_id: consumerId, place_id: placeId, error: error.message }));
    return 0;
  }
  return typeof data === "number" ? data : 0;
}
