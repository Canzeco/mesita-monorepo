// The pay_tabs row as the live pay doors read it (MESITA-3559, MESITA-3695).
// MESITA-5239: the guest-led tab flow is gone; what is left is the guest's
// read of a tab (consumer-web-get-tab), its tokens, callTabRpc and the
// refusals that the bill and visit-web-* doors answer with.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { mintProofToken, tabUrl } from "./proof.ts";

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

/** pay_tab_guest_pay raises `guest_refused:<json>` on any refusal (so the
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
  paying: [409, "The guest is already paying this tab"],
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
  billed: [409, "The waiter already sent the bill"],
  waiting_bill: [409, "The waiter has not sent the bill yet"],
  amount_required: [400, "Type an amount"],
  // MESITA-3707: guest pays, waiter verifies.
  forbidden: [403, "This payment is for another place"],
  verified: [409, "The waiter already verified this payment"],
  not_paid: [409, "This payment is not paid yet"],
  guest_tab: [409, "This payment can only be cancelled"],
  // MESITA-3772: one open guest payment at a time; the detail names it
  // (open_tab_id, open_place_id).
  too_many_open: [409, "Get your open payment signed or close it before paying again."],
  not_guest: [409, "Only a payment you made yourself can be closed"],
  staff_code_needed: [403, "Type the waiter code"],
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

export type TabRow = {
  id: string;
  place_id: string;
  consumer_id: string | null;
  status: string;
  currency: string;
  livemode: boolean;
  bill_cents: number | null;
  tip_cents: number;
  ticket: string | null;
  bill_version: number;
  waiter_name: string | null;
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
  /** Read only by the guest's list (consumer-web-list-visits). */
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
};

export const TAB_COLUMNS =
  "id, place_id, consumer_id, status, currency, livemode, bill_cents, tip_cents, ticket, bill_version, waiter_name, staff_key_hash, credit_cents, cash_bill_cents, cash_tip_cents, card_bill_cents, card_tip_cents, cash_received_cents, billed_at, paying_at, paid_at, expires_at, updated_at, created_at, verified_at, verified_key_hash, end_reason, signing_at";
const PART_COLUMNS =
  "id, part, status, credit_cents, outside_cents, card_cents, tip_cents, paid_at, proof_token, created_at, held_at, pay_with";
/** The guest's list reads only what a status needs (MESITA-3688): never
 *  `proof_token`, which PART_COLUMNS carries. */
export const LIST_PART_COLUMNS = "id, tab_id, status, paid_at";

/** A tab past its time reads expired before any sweep writes it, unless a
 *  part is still in flight. */
export function effectiveStatus(t: TabRow, parts: TabPartRow[], nowMs: number): string {
  if (!["waiting_bill", "billed", "paying"].includes(t.status)) return t.status;
  if (Date.parse(t.expires_at) > nowMs) return t.status;
  if (parts.some((p) => p.status === "open" || p.status === "opening")) return t.status;
  return parts.some((p) => p.paid_at) ? "paid" : "expired";
}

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
  spendableCents: number;
  /** Cash Payments is on here (MESITA-3589): a cash part is allowed. */
  cashOk: boolean;
  nowMs: number;
}) {
  const money = tabMoney(t);
  return {
    tab_id: t.id,
    place: { id: t.place_id, name: extra.placeName },
    status: effectiveStatus(t, parts, extra.nowMs),
    currency: t.currency,
    bill_cents: t.bill_cents,
    tip_suggested_cents: t.tip_cents,
    bill_version: t.bill_version,
    ticket: t.ticket,
    waiter_name: t.waiter_name,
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

export async function readTabById(admin: SupabaseClient, tabId: string): Promise<TabRow | null> {
  const { data, error } = await admin.from("pay_tabs").select(TAB_COLUMNS).eq("id", tabId).maybeSingle();
  if (error) throw new Error(`pay_tabs_read: ${error.message}`);
  return (data as TabRow | null) ?? null;
}


export async function readTabParts(admin: SupabaseClient, tabId: string): Promise<TabPartRow[]> {
  const { data, error } = await admin.from("wallet_payments").select(PART_COLUMNS).eq("tab_id", tabId).order("created_at", { ascending: true });
  if (error) throw new Error(`tab_parts_read: ${error.message}`);
  return (data ?? []) as TabPartRow[];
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

