// Waiter-led pay (MESITA-4823). The guest shows one general QR;
// the waiter scans it on service.mesita.ai, types the bill and
// the tip and sends. THE HANDSHAKE (MESITA-4889): the guest's Pay and the
// waiter's Receive, in any order, on the same version; the second one spends
// the credits and grants the cashback.
//
//   consumer-pay-code-get  pay_code_set         the QR, and the guest's poll
//   consumer-bill-answer   pay_bill_accept | pay_bill_decline | cancel
//   service-sign-in          pay_code_place       the scan: the QR's place, no code (MESITA-5464)
//   service-bill-open        pay_bill_open        the scan
//   service-bill-code        waiter_code_check    the waiter's code (MESITA-5773, flag waiter_codes)
//   service-bill-send        pay_bill_send        the bill, or an edit
//   service-bill-get         reads                the waiter's poll
//   service-bill-close       receive | unreceive | cancel
//
// TEN MINUTES (MESITA-5236): a ticket ends at deadline_at (created + 10 min),
// never moved. Every bad ending goes through endTicket → pay_bill_end:
//
//   open ─send─▶ sent ─Pay─▶ accepted ─Receive─▶ paid
//    │  ◀─fix──  │ ⇅ declined     │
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
// The waiter reads the guest's photo and first name (MESITA-4878) and, from the
// moment the bill is sent, what to collect and the credits this bill uses (Pato,
// MESITA-4889: "Build it"): they may tap first. Never the cashback.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { MAX_PAYMENT_INPUT_CENTS } from "../wallet/money.ts";
import { AWAY_SECONDS, type PayBillGrace, readPayBillGrace } from "../wallet/money-config.ts";
import { isUuid } from "../places/place-id.ts";
import { isProofToken, mintProofToken, payCodeUrl } from "./proof.ts";
import { callTabRpc } from "./tab.ts";
import { readWalletPlaces } from "../wallet/wallet.ts";
import { staffDeviceHash } from "./staff.ts";
import { checkScanToken, readScanEpoch, scanTokenSecret } from "./scan-token.ts";
import { insertConsumerNotification } from "../reservations/reservation-notification.ts";
import { type TicketStatusKey, visitCancelReason, type VisitCancelReason, visitTicketStatus } from "../tickets/catalog.ts";
import { tellPlace, tellPlaces } from "../business/place-live.ts";
import { flagOn, flagOnOrThrow } from "../core/flags.ts";
import { billTopic } from "../core/realtime.ts";
import { limitHit, limitSubjectId, readLimit } from "../core/limits.ts";
import { waiterCodeHash, WAITER_CODE_DIGITS } from "../business/waiter-codes.ts";
import { LIMIT_CEILINGS } from "../admin/limits.ts";

/** A ticket's whole life (MESITA-5236). */
export const TICKET_MIN = 10;

export type BillStatus = "open" | "sent" | "accepted" | "declined" | "paid" | "cancelled" | "expired";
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
  /** The version the waiter tapped Receive on, before the guest paid. */
  received_version: number | null;
  /** What they said they took with it; outlives a change (MESITA-4889). */
  took_cents: number | null;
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
  /** MESITA-5773: the waiter code that handled the bill (waiter_code_check),
   *  null until the waiter types one. Never shown to the guest. */
  waiter_code_id?: string | null;
};

export type EndedBy = "guest" | "waiter" | "timer";
/** Who ends a ticket through endTicket. */
export type EndBy = EndedBy | "left:guest" | "left:waiter";

export const BILL_COLUMNS =
  "id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote, expires_at, created_at, updated_at, received_version, took_cents, left_by, deadline_at, ended_by, not_mine, guest_seen_at, waiter_seen_at, guest_away_until, waiter_away_until, tender, credit_cents, cash_cents, card_cents, held_at, charging_at, paid_at, needs_review_at, ending_at, end_reason, ticket, cancel_reason, waiter_code_id";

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

const view = (b: BillRow, nowMs: number) => ({
  id: b.id,
  state: billState(b, nowMs),
  // The catalog's status and the reason of a Cancelled one (MESITA-5543).
  // `state` stays: it is the handshake's step, and installed builds read it.
  ...billTicket(b, nowMs),
  version: b.version,
  currency: b.currency,
  bill_cents: b.bill_cents,
  tip_cents: b.tip_cents,
  // One clock (MESITA-5236). expires_at stays for installed phone builds.
  expires_at: b.deadline_at,
  deadline_at: b.deadline_at,
  updated_at: b.updated_at,
  test_mode: !b.livemode,
  waiter_ready: b.status === "sent" && b.received_version === b.version,
  took_cents: b.took_cents,
  left_by: b.left_by ?? null,
  ended_by: b.ended_by ?? null,
  not_mine: b.not_mine ?? false,
  // A PAYMENT STUCK IN CONFIRMING (MESITA-5274): past the review cap Mesita
  // settles it by hand; both phones say so instead of a spinner forever.
  checking: billState(b, nowMs) === "confirming" && !!b.needs_review_at,
});

/** Quiet this long and the other phone gets a line (MESITA-5271). */
export const QUIET_SHOWN_SECONDS = 20;

type QuietBill =
  & Pick<BillRow, "status" | "version" | "received_version" | "updated_at" | "deadline_at" | "ended_by" | "left_by" | "guest_seen_at" | "waiter_seen_at">
  & Partial<Pick<BillRow, "charging_at" | "ending_at" | "guest_away_until" | "waiter_away_until">>;

/** When the OTHER side's silence started, as `viewer` judges it, in ms; null
 *  when that side is not watched now (pay_bill_seen's turn rules). Its last
 *  read, the bill's last change or the end of its lock allowance (MESITA-5940),
 *  whichever is latest: an allowance puts it in the future. Pure. */
export function quietSince(b: QuietBill, viewer: "guest" | "waiter"): number | null {
  if (!["open", "sent", "declined", "accepted"].includes(b.status) || b.ended_by || b.left_by) return null;
  if (b.status === "accepted" && (b.charging_at || b.ending_at)) return null;
  // Before Send (and while a decline is fixed) only the waiter is watched.
  if (viewer === "waiter" && (b.status === "open" || b.status === "declined")) return null;
  // A side that gave its half may put the phone away.
  if (viewer === "waiter" && b.status === "accepted") return null;
  if (viewer === "guest" && b.received_version !== null && b.received_version === b.version) return null;
  const seen = viewer === "guest" ? b.waiter_seen_at : b.guest_seen_at;
  const away = viewer === "guest" ? b.waiter_away_until : b.guest_away_until;
  const changed = Date.parse(b.updated_at);
  return Math.max(seen ? Date.parse(seen) : changed, changed, away ? Date.parse(away) : changed);
}

/** THE OTHER PHONE IS QUIET (Pato, MESITA-5271: both screens say it before the
 *  kill). The twin of pay_bill_seen's rules, read from the viewer's side: the
 *  viewer's own poll is what ends the ticket for the other side, so it is the
 *  viewer who is told. Null when the other side is not watched now (not their
 *  turn) or has read within QUIET_SHOWN_SECONDS, or within its grace when
 *  that is shorter: a grace under the line (the waiter's 15 s default,
 *  MESITA-5823) is answered once it runs out, with closes_in_s 0, so the
 *  sweep (silentSide) ends at the grace and never at the line. `closes_in_s`
 *  can be up to 5 s early (stamps are throttled), so the screens say "about".
 *  It counts down to the configured grace (MESITA-5715). Pure. */
export function otherQuiet(
  b: QuietBill,
  viewer: "guest" | "waiter",
  nowMs: number,
  grace: PayBillGrace,
): { quiet_s: number; closes_in_s: number } | null {
  const otherAt = quietSince(b, viewer);
  if (otherAt === null) return null;
  const quiet = Math.floor((nowMs - otherAt) / 1000);
  const gone = goneSeconds(viewer, grace);
  if (!Number.isFinite(quiet) || quiet < Math.min(QUIET_SHOWN_SECONDS, gone)) return null;
  const closesIn = Math.max(gone - quiet, 0);
  // The 10-minute clock ends it first: the screens show that clock instead.
  const clockLeft = Math.floor((Date.parse(b.deadline_at) - nowMs) / 1000);
  if (Number.isFinite(clockLeft) && clockLeft <= closesIn) return null;
  return { quiet_s: quiet, closes_in_s: closesIn };
}

/** The guest's read: every number they accept. Pure. */
export function guestBillView(b: BillRow, nowMs: number, grace: PayBillGrace) {
  return {
    ...view(b, nowMs),
    quote: b.status === "open" ? null : b.quote,
    // The app's two ids for a bill it accepted and a bill paid: one row now.
    attempt_id: b.tender ? b.id : null,
    tab_id: b.status === "paid" ? b.id : null,
    other_quiet: otherQuiet(b, "guest", nowMs, grace),
  };
}

/** The waiter's read: what to collect and why, from the moment it is sent
 *  (MESITA-4889). Never the cashback. `topic` is liveBillTopic's answer
 *  (MESITA-5740): the bill's Realtime topic, or null. `code` is readBillCode's
 *  answer (MESITA-5773): the waiter-code step and, once done, the name. Pure. */
export function staffBillView(b: BillRow, nowMs: number, grace: PayBillGrace, topic: string | null = null, code: BillCode = CODE_OFF) {
  const q = b.status === "accepted" || b.status === "paid" || b.status === "sent" ? b.quote : null;
  return {
    ...view(b, nowMs),
    credit_cents: q?.credit_cents ?? 0,
    outside_bill_cents: q?.outside_bill_cents ?? null,
    outside_cents: q?.outside_cents ?? null,
    other_quiet: otherQuiet(b, "waiter", nowMs, grace),
    topic,
    code_step: code.code_step,
    waiter_name: code.waiter_name,
  };
}

// ── Keys ────────────────────────────────────────────────────────────────────

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export const hashPayCode = (token: string) => sha256Hex(`pay-code:${token}`);

export function mintPayCode() {
  const token = mintProofToken();
  return { token, url: payCodeUrl(token) };
}

// ── Reading what arrives ────────────────────────────────────────────────────

export type OpenBy = { kind: "token"; token: string } | { kind: "again"; billId: string };

export function readOpenBy(b: Record<string, unknown>): OpenBy | null {
  if (b.again_bill_id !== undefined) return isUuid(b.again_bill_id) ? { kind: "again", billId: b.again_bill_id } : null;
  return isProofToken(b.token) ? { kind: "token", token: b.token } : null;
}

/** What the waiter scanned: the guest's QR, or a bill it opened (MESITA-5464). */
export function readSignInBy(b: Record<string, unknown>): { kind: "token"; token: string } | { kind: "bill"; billId: string } | null {
  if (b.bill_id !== undefined) return isUuid(b.bill_id) ? { kind: "bill", billId: b.bill_id } : null;
  return isProofToken(b.token) ? { kind: "token", token: b.token } : null;
}

export function readCents(v: unknown, min: number): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= MAX_PAYMENT_INPUT_CENTS ? v : null;
}

// ── Staff ───────────────────────────────────────────────────────────────────

/** The place this phone's scan token is for, or null: scan_needed (also when
 *  the owner revoked the place's tokens, MESITA-6209). Answers
 *  the phone's hash (kept on the bill) too. MESITA-5464: no waiter codes. */
export async function billStaff(
  admin: SupabaseClient,
  serviceKey: string,
  body: Record<string, unknown>,
  nowMs: number,
): Promise<{ placeId: string; keyHash: string } | null> {
  const { place_id: placeId, staff_token: token } = body;
  if (!isUuid(placeId)) return null;
  const key = await checkScanToken(scanTokenSecret(serviceKey), placeId, token, nowMs);
  // MESITA-6209: read only once the signature holds; a token minted before the
  // owner bumped the place's epoch is revoked.
  if (!key || key.epoch !== await readScanEpoch(admin, placeId)) return null;
  return { placeId, keyHash: await staffDeviceHash(key.jti) };
}

// ── The database ────────────────────────────────────────────────────────────

/** What the waiter is typing now (MESITA-4883): display only. */
export const TYPING_STEPS = ["bill", "tip"] as const;
export type Typing = {
  bill_cents: number;
  tip_cents: number;
  step: (typeof TYPING_STEPS)[number];
  /** MESITA-5290: scan + 10 min, the counter both phones run. */
  deadline_at: string | null;
};
/** The waiter's page sends every five seconds at most; past this it stopped. */
export const TYPING_STALE_MS = 15_000;

type DraftRow = { draft_bill_cents: number | null; draft_tip_cents: number | null; draft_step: string | null; draft_at: string | null; scanned_at?: string | null };

/** MESITA-5290: the ten minutes start at the scan; while a waiter is typing,
 *  the guest's counter runs to scan + 10 min. */
export function scanDeadline(r: Pick<DraftRow, "scanned_at"> | null): string | null {
  const at = r?.scanned_at ? Date.parse(r.scanned_at) : NaN;
  return Number.isFinite(at) ? new Date(at + TICKET_MIN * 60_000).toISOString() : null;
}
/** Pure. */
export function typingOf(r: DraftRow | null, nowMs: number): Typing | null {
  const step = TYPING_STEPS.find((x) => x === r?.draft_step);
  if (!r?.draft_at || !step || nowMs - Date.parse(r.draft_at) > TYPING_STALE_MS) return null;
  return { bill_cents: r.draft_bill_cents ?? 0, tip_cents: r.draft_tip_cents ?? 0, step, deadline_at: scanDeadline(r) };
}

export async function readTyping(admin: SupabaseClient, consumerId: string, nowMs: number): Promise<Typing | null> {
  const { data, error } = await admin.from("pay_codes").select("draft_bill_cents, draft_tip_cents, draft_step, draft_at, scanned_at").eq("consumer_id", consumerId).maybeSingle();
  if (error) throw new Error(`pay_codes_draft: ${error.message}`);
  return typingOf(data as DraftRow | null, nowMs);
}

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
// numbers saved on Admin › Offers, read once per request by readPayBillGrace
// (money-config.ts) and handed down to every function here. The constants are
// the defaults that reader falls back to, kept exported from this file.
export { GONE_SECONDS, GUEST_GONE_SECONDS } from "../wallet/money-config.ts";

/** How long the OTHER side may be silent before `side`'s poll ends the
 *  ticket: the waiter's poll judges the guest, the guest's the waiter. Pure. */
export function goneSeconds(side: "guest" | "waiter", grace: PayBillGrace): number {
  return side === "waiter" ? grace.guest_seconds : grace.waiter_seconds;
}

/** Stamps `side` on the bill; when the other side is gone or the clock ran
 *  out, ends the ticket through endTicket. Returns the bill as it now stands.
 *  Never throws on the ending: a failed end leaves it for the next poll. */
export async function seeBill(admin: SupabaseClient, b: BillRow, side: "guest" | "waiter", grace: PayBillGrace): Promise<BillRow> {
  if (!["open", "sent", "declined", "accepted"].includes(b.status) || b.ended_by || b.left_by) return b;
  const r = await callTabRpc(admin, "pay_bill_seen", { p_bill_id: b.id, p_side: side, p_gone_seconds: goneSeconds(side, grace) });
  const left = r.ok === true && (r.left === "guest" || r.left === "waiter") ? r.left : null;
  const by: EndBy | null = r.ok === true && r.deadline_passed === true ? "timer" : left ? `left:${left}` : null;
  if (!by) return b;
  try {
    await endTicket(admin, b, by);
  } catch (err) {
    console.error(`[pay-bill] see ${b.id}: ${err instanceof Error ? err.message : String(err)}`);
  }
  return (await readBill(admin, b.id)) ?? b;
}

/** THE AWAY READ (MESITA-5940): `side`'s screen is leaving (a locked phone,
 *  another app) with this bill live. pay_bill_away stamps it seen and excuses
 *  its silence for AWAY_SECONDS more, so its grace runs from there. Ends
 *  nothing and judges nothing: the next read does. Returns the allowance's
 *  end, or null when the bill no longer runs. */
export async function awayBill(admin: SupabaseClient, billId: string, side: "guest" | "waiter"): Promise<string | null> {
  const r = await callTabRpc(admin, "pay_bill_away", { p_bill_id: billId, p_side: side, p_seconds: AWAY_SECONDS });
  if (r.ok !== true) throw new Error(`pay_bill_away: ${String(r.code ?? "refused")}`);
  return typeof r.away_until === "string" ? r.away_until : null;
}

export type EndResult =
  | { ok: true; outcome: "ended" | "already"; endedBy: EndedBy | null; leftBy: "guest" | "waiter" | null }
  | { ok: false; code: "paid" | "confirming" | "live" | "forbidden" | "gone" | "try_again" | "bad_request"; tabId?: string | null };

/** THE ONE DOOR that ends a ticket (MESITA-5236): either side's ✕, the timer
 *  and a silent side. pay_bill_end does it in one locked transaction, an
 *  accepted bill's held credit freed with it (MESITA-5452); it refuses a paid
 *  bill, one whose payment is going through (confirming) and, for the timer,
 *  one still on its clock (live). A fresh ending logs one line and tells the
 *  guest (not for their own ✕). `scope` names the caller for its checks.
 *  `why` (MESITA-5702) is the reason and note stored with the ending: a key of
 *  VISIT_CANCEL_REASONS and at most 140 characters; pay_bill_end refuses
 *  another key (bad_request) and, with none, stores the reason who ended it
 *  gives. Each is sent only when set. */
export async function endTicket(
  admin: SupabaseClient,
  b: BillRow,
  by: EndBy,
  scope: { placeId?: string; consumerId?: string } = {},
  why: { reason?: VisitCancelReason | null; note?: string | null } = {},
  live: { places?: Set<string> } = {},
): Promise<EndResult> {
  const r = await callTabRpc(admin, "pay_bill_end", {
    p_bill_id: b.id,
    p_by: by,
    p_place_id: scope.placeId ?? (by === "guest" ? null : b.place_id),
    p_consumer_id: scope.consumerId ?? (by === "guest" ? b.consumer_id : null),
    ...(why.reason ? { p_reason: why.reason } : {}),
    ...(why.note ? { p_note: why.note } : {}),
  });
  if (r.ok !== true) {
    const code = String(r.code ?? "gone");
    return { ok: false, code: (["paid", "confirming", "live", "forbidden", "gone", "bad_request"].includes(code) ? code : "try_again") as "gone", tabId: (r.tab_id as string | null | undefined) ?? null };
  }
  const endedBy = (r.ended_by ?? null) as EndedBy | null;
  const leftBy = (r.left_by ?? null) as "guest" | "waiter" | null;
  if (r.outcome === "ended") {
    console.log("[pay-bill] ended", JSON.stringify({
      bill_id: b.id,
      by,
      status_before: r.status_before ?? b.status,
      secs_since_created: Math.round((Date.now() - (Date.parse(b.deadline_at) - TICKET_MIN * 60_000)) / 1000),
      livemode: b.livemode,
    }));
    if (by !== "guest") await tellGuest(admin, b, by);
    // MESITA-5806: the place's open Monitor re-reads its lists. A sweep
    // passes `live.places` and tells each place once at its end (MESITA-5892).
    if (live.places) live.places.add(b.place_id);
    else await tellPlace(admin, "bill", b.id, b.place_id);
    return { ok: true, outcome: "ended", endedBy, leftBy };
  }
  return { ok: true, outcome: "already", endedBy, leftBy };
}

/** What the guest's notification says ended it. Pure. */
export function endedOf(by: Exclude<EndBy, "guest">): { ended: "waiter" | "timer" | "left"; left: "guest" | "waiter" | null } {
  if (by === "waiter" || by === "timer") return { ended: by, left: null };
  return { ended: "left", left: by === "left:guest" ? "guest" : "waiter" };
}

/** The guest's Me › Notifications row for a ticket that ended unpaid: one
 *  per bill (the unique key). Words: a failed write is logged, never fails.
 *  Exported for guest-bill.ts: pay_bill_accept ends an older expired bill
 *  itself and answers its id (MESITA-6202). */
export async function tellGuest(admin: SupabaseClient, b: BillRow, by: Exclude<EndBy, "guest">) {
  const places = await readWalletPlaces(admin, [b.place_id]);
  const place = places.ok ? places.places.get(b.place_id) : undefined;
  const { error } = await insertConsumerNotification(admin, {
    consumer_id: b.consumer_id,
    kind: "ticket_ended",
    payload: {
      key: b.id,
      place_id: b.place_id,
      place_name: place?.name ?? null,
      place_photo_url: place?.photo ?? null,
      ...endedOf(by),
      amount_cents: b.bill_cents === null ? null : b.bill_cents + b.tip_cents,
      currency: b.currency,
    },
  });
  if (error && error.code !== "23505") console.error(`[pay-bill] ticket_ended ${b.id}: ${error.message}`);
}

/** Which side has gone silent past its limit on its turn, or null (MESITA-5273):
 *  the twin of pay_bill_seen read from both sides at once, for the cron when no
 *  phone is left to poll. The waiter is checked first: where both are watched
 *  and both ran out, it is the waiter who left. A ticket whose clock ran out
 *  is the timer's, not a silence. Pure. */
export function silentSide(b: Parameters<typeof otherQuiet>[0], nowMs: number, grace: PayBillGrace): "guest" | "waiter" | null {
  if (otherQuiet(b, "guest", nowMs, grace)?.closes_in_s === 0) return "waiter";
  if (otherQuiet(b, "waiter", nowMs, grace)?.closes_in_s === 0) return "guest";
  return null;
}

/** THE EXACT END (MESITA-5940): the moment, in ms, a running ticket is due to
 *  end with nobody reading it: its clock, or a watched side's silence start
 *  (quietSince) plus that side's grace, whichever comes first. From that
 *  moment on silentSide (or the timer sweep) answers. Null when nothing can
 *  end it now. Pure. */
export function billDueMs(b: QuietBill, grace: PayBillGrace): number | null {
  if (!["open", "sent", "declined", "accepted"].includes(b.status) || b.ended_by || b.left_by) return null;
  if (b.status === "accepted" && (b.charging_at || b.ending_at)) return null;
  const dues = [Date.parse(b.deadline_at)];
  for (const viewer of ["guest", "waiter"] as const) {
    const since = quietSince(b, viewer);
    if (since !== null) dues.push(since + goneSeconds(viewer, grace) * 1000);
  }
  const due = Math.min(...dues.filter(Number.isFinite));
  return Number.isFinite(due) ? due : null;
}

/** The next moment after `nowMs` one of this universe's running tickets is
 *  due to end (billDueMs), or null. The bill sweep waits for it inside its
 *  minute instead of ending it up to a minute late (sweep-cron.ts). */
export async function nextBillDueMs(admin: SupabaseClient, livemode: boolean, nowMs = Date.now()): Promise<number | null> {
  const grace = await readPayBillGrace(admin);
  const { data, error } = await admin.from("pay_bills").select(BILL_COLUMNS)
    .eq("livemode", livemode).in("status", ["open", "sent", "declined", "accepted"])
    .is("ended_by", null).is("left_by", null)
    .gt("deadline_at", new Date(nowMs).toISOString())
    .order("deadline_at", { ascending: true }).limit(200);
  if (error) throw new Error(`pay_bills_next_due: ${error.message}`);
  let next: number | null = null;
  for (const b of (data ?? []) as BillRow[]) {
    const due = billDueMs(b, grace);
    if (due !== null && due > nowMs && (next === null || due < next)) next = due;
  }
  return next;
}

/** THE SILENT SWEEP (MESITA-5273): with both phones gone nobody polls, so a
 *  side silent past its limit was ended only by the 10-minute clock. The cron
 *  ends it as that side leaving, through endTicket, so the hold comes back
 *  minutes sooner and the guest is told why. The grace is read here, once per
 *  sweep (MESITA-5715). Only tickets unchanged for the shorter of the two
 *  graces are read: no side can be past its limit on a newer one. Each place
 *  whose ticket ended is told once, at the end (MESITA-5892), or added to
 *  `places` for a caller that tells them itself. */
export async function sweepSilentBills(admin: SupabaseClient, livemode: boolean, nowMs = Date.now(), places?: Set<string>): Promise<{ ended: number; failed: number }> {
  const told = places ?? new Set<string>();
  const grace = await readPayBillGrace(admin);
  const shortest = Math.min(grace.guest_seconds, grace.waiter_seconds);
  const { data, error } = await admin.from("pay_bills").select(BILL_COLUMNS)
    .eq("livemode", livemode).in("status", ["open", "sent", "declined", "accepted"])
    .is("ended_by", null).is("left_by", null)
    .gt("deadline_at", new Date(nowMs).toISOString())
    .lte("updated_at", new Date(nowMs - shortest * 1000).toISOString())
    .order("updated_at", { ascending: true }).limit(200);
  if (error) throw new Error(`pay_bills_silent_sweep: ${error.message}`);
  let ended = 0, failed = 0;
  for (const b of (data ?? []) as BillRow[]) {
    try {
      const side = silentSide(b, nowMs, grace);
      if (!side) continue;
      const r = await endTicket(admin, b, `left:${side}`, {}, {}, { places: told });
      if (r.ok && r.outcome === "ended") ended++;
      else if (!r.ok && r.code === "try_again") failed++;
    } catch (err) {
      failed++;
      console.error(`[pay-bill] silent sweep ${b.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (!places) await tellPlaces(admin, "bill", told);
  return { ended, failed };
}

/** The settle cron's sweep (MESITA-5236): live tickets of this universe past
 *  their clock end through endTicket, so the hold comes back and the guest is
 *  told even with both phones gone. Places are told as in sweepSilentBills. */
export async function sweepBills(admin: SupabaseClient, livemode: boolean, nowMs = Date.now(), places?: Set<string>): Promise<{ ended: number; failed: number }> {
  const told = places ?? new Set<string>();
  const { data, error } = await admin.from("pay_bills").select(BILL_COLUMNS)
    .eq("livemode", livemode).in("status", ["open", "sent", "declined", "accepted"])
    .is("ended_by", null).is("left_by", null)
    .lte("deadline_at", new Date(nowMs).toISOString())
    .order("deadline_at", { ascending: true }).limit(200);
  if (error) throw new Error(`pay_bills_sweep: ${error.message}`);
  let ended = 0, failed = 0;
  for (const b of (data ?? []) as BillRow[]) {
    try {
      const r = await endTicket(admin, b, "timer", {}, {}, { places: told });
      if (r.ok && r.outcome === "ended") ended++;
      else if (!r.ok && r.code === "try_again") failed++;
    } catch (err) {
      failed++;
      console.error(`[pay-bill] sweep ${b.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (!places) await tellPlaces(admin, "bill", told);
  return { ended, failed };
}

/** THE BILL-OPEN GATE (MESITA-5557, MESITA-5605): Pay Bill is off at this
 *  place. Two switches of the same place_settings row, Mesita's above the
 *  owner's: `admin_pay_off` (written by admin-place-offers-set) and the
 *  owner's Pay Bill switch on Business › Offers, Visit Checkout, stored in
 *  `cash_payments` (written by business-payment-set; on at every place until
 *  an owner turns it off). service-bill-open asks before it opens a bill and
 *  refuses with `pay_off`. Only an explicit false of the owner's switch reads
 *  off: no row reads not set, as before. A failed read throws: the door
 *  answers 500 and opens nothing, never a bill on an unknown switch. */
export type PayBillOffBy = "mesita" | "owner";

/** Pure: who switched Pay Bill off in this row, Mesita first, or null. */
export function payBillOffBy(row: { admin_pay_off?: unknown; cash_payments?: unknown } | null | undefined): PayBillOffBy | null {
  if (row?.admin_pay_off === true) return "mesita";
  if (row?.cash_payments === false) return "owner";
  return null;
}

export async function readPayBillOff(admin: SupabaseClient, placeId: string): Promise<PayBillOffBy | null> {
  const { data, error } = await admin.from("place_settings").select("admin_pay_off, cash_payments").eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`place_settings: ${error.message}`);
  return payBillOffBy(data as { admin_pay_off?: unknown; cash_payments?: unknown } | null);
}

export async function payBillOff(admin: SupabaseClient, placeId: string): Promise<boolean> {
  return (await readPayBillOff(admin, placeId)) !== null;
}

const REFUSALS: Record<string, [number, string]> = {
  pay_off: [409, "Pay Bill is off at this place"],
  code_gone: [404, "That code expired. Ask the guest to show their QR again."],
  gone: [404, "This bill is gone"],
  forbidden: [403, "This bill is for another place"],
  too_many: [409, "Too many bills for this guest. Wait a while."],
  // MESITA-5762: pay_bill_open took no slot of pay_bill_checkouts_per_guest_hour
  // (app_limits); the answer carries retry_at, when a slot frees.
  checkout_limit: [429, "This guest can't start another checkout right now. Try again later."],
  guest_busy: [409, "This guest has another bill open. Ask them to finish it first."],
  not_over: [409, "This bill is still open"],
  amount_required: [400, "Type the bill"],
  stale: [409, "The bill changed on another phone. Check it and try again."],
  accepted: [409, "The guest already accepted this bill"],
  expired: [409, "This bill expired"],
  ended: [409, "This ticket ended"],
  paid: [409, "This bill is already paid"],
  confirming: [409, "Payment in progress. This can take a few seconds."],
  live: [409, "This ticket is still running"],
  try_again: [503, "Couldn't cancel. Try again."],
  cancelled: [409, "This bill was cancelled"],
  declined: [409, "You declined this bill"],
  open: [409, "The waiter is still typing the bill"],
  quote_changed: [409, "The bill changed. Check it again."],
  too_many_open: [409, "You have another bill open. Finish it first."],
  already_final: [409, "This bill is no longer open"],
  // MESITA-5773: the waiter's code. A wrong code, a disabled one and another
  // place's answer the one sentence; the code itself is never in an answer.
  code_needed: [409, "Type your waiter code first"],
  no_codes: [409, "This place has no waiter codes yet. Ask the owner to create them."],
  wrong_code: [409, "That code didn't work. Check it and try again."],
  wrong_code_limit: [409, "Too many wrong codes. This checkout ended."],
  not_available: [404, "Waiter codes are not on yet"],
  // MESITA-5933: the flag waiter_codes could not be read, so Send cannot know
  // whether a code is needed and sends nothing (fail closed).
  code_unchecked: [503, "Couldn't check the waiter code. Try again."],
};

export function billRefusal(r: Record<string, unknown>): { status: number; body: Record<string, unknown> } {
  const code = typeof r.code === "string" ? r.code : "refused";
  // MESITA-5949: pay_bill_send answers code_needed itself; with code_step
  // no_codes the sentence says why no code can be typed.
  const [status, error] = code === "code_needed" && r.code_step === "no_codes"
    ? [REFUSALS.code_needed[0], REFUSALS.no_codes[1]]
    : REFUSALS[code] ?? [409, "That did not go through. Try again."];
  const { ok: _ok, ...detail } = r;
  return { status, body: { ...detail, ok: false, code, error } };
}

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

// ── The waiter's code (MESITA-5773) ─────────────────────────────────────────
// Behind the flag `waiter_codes`. On, the waiter types their code on each
// bill (service-bill-code) before it is sent: waiter_code_check (MESITA-5710)
// stamps the bill with the code that matched, or counts one wrong try on the
// bill under its lock. The try that reaches the limit ends the checkout
// through endTicket with the stored reason wrong_code_limit (MESITA-5702),
// and that one ending logs one hit of waiter_code_wrong_tries_per_checkout
// (MESITA-5708). Off, nothing here is read: code_step is `off` and every
// door answers as before.
//
// The code is never logged, stored or answered: only its keyed hash
// (waiterCodeHash, the owner's side's own) reaches the database. A wrong
// code, a disabled code and another place's code take the same one lookup
// and answer the same sentence.

export type CodeStep = "off" | "needed" | "done" | "no_codes";
export type BillCode = { code_step: CodeStep; waiter_name: string | null };
export const CODE_OFF: BillCode = { code_step: "off", waiter_name: null };

const WAITER_CODE_KEY = "waiter_code_wrong_tries_per_checkout" as const;
/** The number of wrong tries when the limit's row cannot be read or has none. */
export const WAITER_CODE_TRIES_FALLBACK = 5;

/** A code as typed: exactly WAITER_CODE_DIGITS digits. Pure. */
export function isWaiterCode(v: unknown): v is string {
  return typeof v === "string" && v.length === WAITER_CODE_DIGITS && /^[0-9]+$/.test(v);
}

/** Wrong tries a checkout allows, from Admin › Limits. A row that is off
 *  lifts the lockout to the console's ceiling for the key, never to none:
 *  four digits would be guessable within one checkout. A failed read or a
 *  missing row is WAITER_CODE_TRIES_FALLBACK. */
export async function waiterCodeTries(admin: SupabaseClient): Promise<number> {
  const r = await readLimit(admin, WAITER_CODE_KEY);
  if (r.status === "on") return r.max;
  if (r.status === "off") return LIMIT_CEILINGS[WAITER_CODE_KEY];
  if (r.status === "failed") console.error("[pay-bill] waiter-code limit not read; the fallback counts:", r.error);
  return WAITER_CODE_TRIES_FALLBACK;
}

async function placeHasActiveCode(admin: SupabaseClient, placeId: string): Promise<boolean> {
  const { data, error } = await admin.from("place_waiter_codes").select("id").eq("place_id", placeId).is("disabled_at", null).limit(1);
  if (error) throw new Error(`place_waiter_codes: ${error.message}`);
  return Array.isArray(data) && data.length > 0;
}

/** The bill's code step, read now. Flag off: CODE_OFF and nothing else is
 *  read. Done once the bill holds a code (its name even if the owner has
 *  since disabled it); else needed, or no_codes when the place holds no
 *  active code. A failed read throws: the door answers 500. */
export async function readBillCode(admin: SupabaseClient, b: Pick<BillRow, "place_id" | "waiter_code_id">): Promise<BillCode> {
  if (!(await flagOn(admin, "waiter_codes"))) return CODE_OFF;
  if (b.waiter_code_id) {
    const { data, error } = await admin.from("place_waiter_codes").select("name").eq("id", b.waiter_code_id).maybeSingle();
    if (error) throw new Error(`place_waiter_codes: ${error.message}`);
    return { code_step: "done", waiter_name: (data as { name?: string } | null)?.name ?? null };
  }
  return { code_step: (await placeHasActiveCode(admin, b.place_id)) ? "needed" : "no_codes", waiter_name: null };
}

/** service-bill-send's gate: the refusal for a bill whose code step is
 *  needed or no_codes, else null (flag off, a code on the bill, or a bill
 *  this place cannot see, which pay_bill_send refuses as before). Fails
 *  closed (MESITA-5933): when the flag cannot be read, the refusal is 503
 *  code_unchecked and nothing is sent, never a bill with no code.
 *  The early answer only: pay_bill_send checks the code again under the
 *  bill's lock and refuses code_needed itself (MESITA-5949), so a direct
 *  call, or a code check racing this read, never sends a bill with no code. */
export async function billCodeRefusal(admin: SupabaseClient, billId: string, placeId: string): Promise<{ status: number; body: Record<string, unknown> } | null> {
  let on: boolean;
  try {
    on = await flagOnOrThrow(admin, "waiter_codes");
  } catch (e) {
    console.error("[pay-bill] waiter_codes not read; the send is refused:", JSON.stringify({ bill_id: billId, place_id: placeId, error: e instanceof Error ? e.message : String(e) }));
    return billRefusal({ code: "code_unchecked" });
  }
  if (!on) return null;
  const bill = await readBill(admin, billId);
  if (!bill || bill.place_id !== placeId || bill.waiter_code_id) return null;
  const step = (await placeHasActiveCode(admin, placeId)) ? "needed" : "no_codes";
  return billRefusal({ code: "code_needed", code_step: step });
}

/** service-bill-code's door (MESITA-5933): the body's shape, then the scan
 *  token, then the flag, then the code. The token comes before the flag, so
 *  a caller with no valid token hears scan_needed whether waiter_codes is on
 *  or off and learns nothing about it. A failed flag read throws: the door
 *  answers 500 and checks nothing. */
export async function billCodeDoor(
  admin: SupabaseClient,
  serviceKey: string,
  body: Record<string, unknown>,
  nowMs: number,
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!isUuid(body.bill_id)) return { status: 400, body: { ok: false, code: "bad_request", error: "That is not a bill" } };
  if (!isWaiterCode(body.code)) return { status: 400, body: { ok: false, code: "bad_request", error: "Type the 4-digit code" } };
  const staff = await billStaff(admin, serviceKey, body, nowMs);
  if (!staff) return { status: 403, body: { ok: false, code: "scan_needed", error: "Scan the guest's QR again" } };
  if (!(await flagOnOrThrow(admin, "waiter_codes"))) return billRefusal({ code: "not_available" });
  return await checkBillCode(admin, serviceKey, body.bill_id, staff.placeId, body.code, nowMs);
}

/** service-bill-code: checks the typed code on the bill. The caller has
 *  checked the flag and the scan token (`placeId` is the token's place). */
export async function checkBillCode(
  admin: SupabaseClient,
  serviceKey: string,
  billId: string,
  placeId: string,
  code: string,
  nowMs: number,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const bill = await readBill(admin, billId);
  if (!bill) return billRefusal({ code: "gone" });
  if (bill.place_id !== placeId) return billRefusal({ code: "forbidden" });
  if (!bill.waiter_code_id && !(await placeHasActiveCode(admin, placeId))) return billRefusal({ code: "no_codes", code_step: "no_codes" });
  const maxTries = await waiterCodeTries(admin);
  const r = await callTabRpc(admin, "waiter_code_check", {
    p_bill_id: bill.id,
    p_place_id: placeId,
    p_code_hash: await waiterCodeHash(serviceKey, placeId, code),
    p_max_tries: maxTries,
    // The server's own time, never a client's (MESITA-5710).
    p_now: new Date(nowMs).toISOString(),
  });
  // Which bill and how it went; never the code or its hash.
  console.log("[service-bill-code]", JSON.stringify({ bill_id: bill.id, place_id: placeId, outcome: r.ok === true ? r.outcome : r.code, tries_left: r.tries_left ?? null }));
  if (r.ok === true) {
    // MESITA-5933: the bill now holds its waiter; an open Monitor shows them
    // at once, not at its next poll. A replay (already) changed nothing.
    if (r.outcome === "matched") await tellPlace(admin, "bill", bill.id, placeId);
    return { status: 200, body: { ok: true, outcome: r.outcome, code_step: "done", waiter_name: typeof r.name === "string" ? r.name : null } };
  }
  if (r.code === "locked") {
    // The try that reached the limit, or one after it on a bill whose ending
    // failed: ending is idempotent, and only the call that ends it logs the hit.
    const end = await endTicket(admin, bill, "waiter", { placeId }, { reason: "wrong_code_limit" });
    if (end.ok && end.outcome === "ended") {
      const hit = await limitHit(admin, WAITER_CODE_KEY, limitSubjectId(bill.id));
      if (!hit.ok) console.error("[service-bill-code] limit hit not logged:", hit.error);
    } else if (!end.ok) {
      console.error("[service-bill-code] checkout not ended at the code limit:", JSON.stringify({ bill_id: bill.id, code: end.code }));
    }
    return billRefusal({ code: "wrong_code_limit", tries_left: 0 });
  }
  if (r.code === "wrong_code") return billRefusal({ code: "wrong_code", tries_left: typeof r.tries_left === "number" ? r.tries_left : null });
  return billRefusal(r);
}
