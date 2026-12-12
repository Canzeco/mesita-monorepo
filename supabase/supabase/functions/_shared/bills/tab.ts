// The guest's read of an accepted or paid bill in the shape the app's tab
// screens read (MESITA-3559, MESITA-3695), its tokens, callTabRpc and the
// refusals that the bill and service-* doors answer with. MESITA-5452: the
// tab is the pay_bills row itself (billAsTab), its parts the wallet_payments
// rows with its bill_id. MESITA-5810: a read answers the bill's state as the
// catalog's `ticket_status` (with `cancel_reason`) and the handshake step
// `state`; the older tab vocabulary is gone.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { mintProofToken, tabUrl } from "./proof.ts";
import type { BillRow, BillState, BillTicket } from "./pay-bill.ts";
import { paidWith } from "../wallet/paid-card.ts";

export const WAITER_NAME_MAX = 40;

export type TabRefusal = { ok: false; status: number; code: string; error: string; detail?: Record<string, unknown> };

export function refuse(status: number, code: string, error: string, detail?: Record<string, unknown>): TabRefusal {
  return { ok: false, status, code, error, ...(detail ? { detail } : {}) };
}

// ── Keys ────────────────────────────────────────────────────────────────────

export const mintTabToken = mintProofToken;
export { tabUrl };

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function hashTabToken(token: string): Promise<string> {
  return sha256Hex(`tab-token:${token}`);
}

/** An RPC may raise `guest_refused:<json>` on a refusal (so the
 *  whole call rolls back); this reads it back as the refusal it carries. */
export function guestRefusal(message: string | undefined): Record<string, unknown> | null {
  const m = /^guest_refused:(\{.*\})$/s.exec(message ?? "");
  if (!m) return null;
  try {
    const r = JSON.parse(m[1]) as Record<string, unknown>;
    return { ...r, ok: false };
  } catch {
    return { ok: false, code: "refused" };
  }
}

// ── What the functions answer ───────────────────────────────────────────────

const REFUSALS: Record<string, [number, string]> = {
  not_found: [404, "This tab is gone"],
  nothing_left: [409, "Nothing is left to pay on this bill"],
  expired: [409, "This tab expired. Open a new one."],
  cancelled: [409, "The guest cancelled this tab"],
  not_billed: [409, "The waiter has not sent the bill yet"],
  // MESITA-5810: refusals named after the older tab words, renamed.
  guest_paying: [409, "The guest is already paying this tab"],
  paid: [409, "This tab is paid"],
  stale: [409, "The bill changed. Check it and try again."],
  parts: [409, "The parts must add up to the bill"],
  card_pending: [409, "The guest's card is still going through"],
  insufficient: [409, "Your credit changed. Try again."],
  outside_limit: [409, "You have paid the waiter here enough times today. Pay with credits instead."],
  closed: [409, "That payment was cancelled. Tap again to start over."],
  taken: [409, "This payment already went through"],
  staff_key: [403, "Type the place code"],
  short: [409, "Not enough cash yet"],
  no_cash: [409, "There is no cash to collect on this tab"],
  bill_sent: [409, "The waiter already sent the bill"],
  amount_required: [400, "Type an amount"],
  // MESITA-3707: guest pays, waiter verifies.
  forbidden: [403, "This payment is for another place"],
  verified: [409, "The waiter already verified this payment"],
  unpaid: [409, "This payment is not paid yet"],
  guest_tab: [409, "This payment can only be cancelled"],
  // MESITA-3772: one open guest payment at a time; the detail names it
  // (open_tab_id, open_place_id).
  too_many_open: [409, "Get your open payment signed or close it before paying again."],
  not_guest: [409, "Only a payment you made yourself can be closed"],
  scan_needed: [403, "Scan the guest's QR again"],
  // MESITA-3776: the guest's ticket number. ticket_paid carries no time and
  // no amount; ticket_paid_by_you carries paid_tab_id.
  ticket_invalid: [400, "That ticket number isn't valid."],
  ticket_paid: [409, "This ticket already has a payment."],
  ticket_paid_by_you: [409, "You already paid this ticket."],
};

/** An RPC's `{ ok: false, code }` as the function answers it. */
export function rpcRefusal(r: Record<string, unknown>): TabRefusal {
  const code = typeof r.code === "string" ? r.code : "refused";
  const [status, error] = REFUSALS[code] ?? [409, "That did not go through"];
  const { ok: _ok, code: _code, ...detail } = r;
  return refuse(status, code, error, Object.keys(detail).length ? detail : undefined);
}

/** The bill pay_bill_cash_receive marked paid now: the bill row's own id as
 *  the RPC answers it (MESITA-5892), or null for a second tap ("already") or
 *  an answer without one. The place is told this id, never the app's
 *  attempt_id. Pure. */
export function receivedBillId(r: Record<string, unknown>): string | null {
  if (r.ok !== true || r.outcome !== "received") return null;
  return typeof r.tab_id === "string" && /^[0-9a-f-]{36}$/i.test(r.tab_id) ? r.tab_id : null;
}

export type TabRow = {
  id: string;
  place_id: string;
  consumer_id: string | null;
  /** The bill's stored status (pay_bills.status), never an older tab word. */
  status: BillRow["status"];
  currency: string;
  livemode: boolean;
  bill_cents: number | null;
  tip_cents: number;
  ticket: string | null;
  bill_version: number;
  staff_key_hash: string | null;
  credit_cents: number;
  cash_bill_cents: number;
  cash_tip_cents: number;
  card_bill_cents: number;
  card_tip_cents: number;
  cash_received_cents: number | null;
  billed_at: string | null;
  paying_at: string | null;
  paid_at: string | null;
  expires_at: string;
  updated_at: string;
  /** Read only by the guest's list (consumer-visits-list). */
  created_at?: string;
  /** MESITA-3707: when a staff phone verified the tab. */
  verified_at?: string | null;
  verified_key_hash?: string | null;
  /** MESITA-3843: why a guest bill ended unpaid (cancelled, rejected,
   *  expired, capture_failed), and a capture in progress at the signature. */
  end_reason?: string | null;
  signing_at?: string | null;
};

export type TabPartRow = {
  id: string;
  part: string | null;
  status: string;
  credit_cents: number;
  outside_cents: number;
  card_cents: number;
  tip_cents: number;
  paid_at: string | null;
  proof_token: string | null;
  created_at: string;
  /** MESITA-3856: when Stripe held this card part for the waiter. */
  held_at?: string | null;
  /** MESITA-4386: express | apple_pay | google_pay on an express card part. */
  pay_with?: string | null;
  /** MESITA-6798: the card Stripe charged (wallet/paid-card.ts). */
  card_brand?: string | null;
  card_last4?: string | null;
};

const PART_COLUMNS =
  "id, part, status, credit_cents, outside_cents, card_cents, tip_cents, paid_at, proof_token, created_at, held_at, pay_with, card_brand, card_last4";
/** The guest's list reads only what a status needs (MESITA-3688): never
 *  `proof_token`, which PART_COLUMNS carries. */
export const LIST_PART_COLUMNS = "id, bill_id, status, paid_at";

/** The amounts both screens show, from the tab's split. */
export function tabMoney(t: TabRow) {
  return {
    credit_cents: t.credit_cents,
    cash_bill_cents: t.cash_bill_cents,
    cash_tip_cents: t.cash_tip_cents,
    cash_due_cents: t.cash_bill_cents + t.cash_tip_cents,
    cash_received_cents: t.cash_received_cents,
    card_bill_cents: t.card_bill_cents,
    card_tip_cents: t.card_tip_cents,
  };
}

export function guestTabView(t: TabRow, parts: TabPartRow[], extra: {
  placeName: string | null;
  /** The place's round photo, so a Visit ticket opened by link or reload
   *  wears it (MESITA-6055). */
  placePhoto?: string | null;
  spendableCents: number;
  /** Cash Payments is on here (MESITA-3589): a cash part is allowed. */
  cashOk: boolean;
  /** The bill's catalog status and cancel reason (billTicket, MESITA-5543). */
  ticket: BillTicket;
  /** The handshake's step (billState), a step and not a status. */
  state: BillState;
}) {
  const money = tabMoney(t);
  return {
    tab_id: t.id,
    place: { id: t.place_id, name: extra.placeName, photo_url: extra.placePhoto ?? null },
    // MESITA-5810: the catalog's status (MESITA-5543), why a cancelled one
    // ended, and the handshake's step. No older tab word.
    ticket_status: extra.ticket.ticket_status,
    cancel_reason: extra.ticket.cancel_reason,
    state: extra.state,
    currency: t.currency,
    bill_cents: t.bill_cents,
    tip_suggested_cents: t.tip_cents,
    bill_version: t.bill_version,
    ticket: t.ticket,
    spendable_cents: extra.spendableCents,
    // MESITA-4708: cash only; no card part for a bill.
    rates: { cash_available: extra.cashOk },
    ...money,
    // MESITA-3780: each part's money, so the Visit page
    // can say what every method charged. Never `proof_token`.
    parts: parts.map((p) => ({
      id: p.id,
      part: p.part,
      status: p.status,
      paid_at: p.paid_at,
      created_at: p.created_at,
      credit_cents: p.credit_cents,
      cash_cents: p.outside_cents,
      card_cents: p.card_cents,
      tip_cents: p.tip_cents,
      // MESITA-3856: a card held for the waiter, not still going through.
      held_at: p.held_at ?? null,
      // MESITA-4386: "Paid with Apple Pay / Google Pay".
      pay_with: p.pay_with ?? null,
      // MESITA-6798: "Visa ·· 4242", the card Stripe charged; null: not known.
      paid_with: paidWith(p),
    })),
    // MESITA-3780: the visit's timeline.
    created_at: t.created_at ?? null,
    billed_at: t.billed_at,
    paying_at: t.paying_at,
    paid_at: t.paid_at,
    expires_at: t.expires_at,
    updated_at: t.updated_at,
    test_mode: !t.livemode,
    // MESITA-5456: split bills and waiter tabs are gone; the app still reads
    // these three keys, so they keep their shape: no table, no share, guest.
    table: null,
    my_share_tab_id: null,
    origin: "guest" as const,
    // MESITA-3707: a guest tab ends with the waiter's Verify.
    verified_at: t.verified_at ?? null,
    // MESITA-3861: Not paid says why; Confirming shows while the card is
    // being charged at the signature.
    end_reason: t.end_reason ?? null,
    signing: !!t.signing_at,
  };
}


// ── The database ────────────────────────────────────────────────────────────

/** What the guest's Not paid says, keyed by the bill's end_reason. */
const TAB_END_REASON: Record<NonNullable<BillRow["end_reason"]>, string> = {
  // A ticket declined at the waiter's Confirm: "The card charge failed."
  // (guest) and "Not charged" (waiter).
  declined: "capture_failed",
  rejected: "rejected",
  expired: "expired",
  cancelled: "cancelled",
};

/** An accepted, paid or ended bill as the tab both screens read. Pure. */
export function billAsTab(b: BillRow): TabRow {
  const cash = b.tender === "cash" ? (b.cash_cents ?? 0) - b.tip_cents : 0;
  const card = b.tender === "card" ? (b.card_cents ?? 0) - b.tip_cents : 0;
  return {
    id: b.id,
    place_id: b.place_id,
    consumer_id: b.consumer_id,
    status: b.status,
    currency: b.currency,
    livemode: b.livemode,
    bill_cents: b.bill_cents,
    tip_cents: b.tip_cents,
    ticket: b.ticket,
    bill_version: 1,
    staff_key_hash: null,
    credit_cents: b.credit_cents ?? 0,
    cash_bill_cents: cash,
    cash_tip_cents: b.tender === "cash" ? b.tip_cents : 0,
    card_bill_cents: card,
    card_tip_cents: b.tender === "card" ? b.tip_cents : 0,
    cash_received_cents: b.status === "paid" && b.tender === "cash" ? b.cash_cents : null,
    billed_at: b.held_at ?? b.created_at,
    paying_at: b.held_at ?? b.created_at,
    paid_at: b.paid_at,
    expires_at: b.deadline_at,
    updated_at: b.updated_at,
    created_at: b.created_at,
    verified_at: b.paid_at,
    end_reason: b.end_reason ? TAB_END_REASON[b.end_reason] : null,
    signing_at: b.status === "accepted" ? b.charging_at : null,
  };
}

/** The bill's money rows; while it is not paid a part reads held once the
 *  bill is (the waiter's card_pending is false only then). */
export async function readBillParts(admin: SupabaseClient, b: Pick<BillRow, "id" | "held_at" | "status">): Promise<TabPartRow[]> {
  const { data, error } = await admin.from("wallet_payments").select(PART_COLUMNS).eq("bill_id", b.id).order("created_at", { ascending: true });
  if (error) throw new Error(`bill_parts_read: ${error.message}`);
  const rows = (data ?? []) as TabPartRow[];
  return b.status === "paid" ? rows : rows.map((p) => ({ ...p, held_at: b.held_at ?? p.held_at ?? null }));
}

export type Rpc = Pick<SupabaseClient, "rpc">;

export async function callTabRpc(admin: Rpc, fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) {
    // MESITA-3707: the guest's tap raises its refusal so nothing survives it.
    const g = guestRefusal(error.message);
    if (g) return g;
    throw new Error(`${fn}: ${error.message}`);
  }
  const r = (data ?? null) as Record<string, unknown> | null;
  if (!r) throw new Error(`${fn}: no answer`);
  return r;
}

