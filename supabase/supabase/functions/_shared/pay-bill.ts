// Waiter-led pay (MESITA-4823). The guest shows one general QR;
// the waiter scans it on service.mesita.ai, types the bill and
// the tip and sends. THE HANDSHAKE (MESITA-4889): the guest's Pay and the
// waiter's Receive, in any order, on the same version; the second one spends
// the credits and grants the cashback.
//
//   consumer-web-get-pay-code  pay_guest_code_set   the QR, and the guest's poll
//   consumer-web-answer-bill   pay_bill_accept | pay_bill_decline | cancel
//   visit-web-sign-in          waiter_code_try      the waiter code, typed on each bill
//   visit-web-open-bill        pay_bill_open        the scan
//   visit-web-send-bill        pay_bill_send        the bill, or an edit
//   visit-web-get-bill         reads                the waiter's poll
//   visit-web-close-bill       receive | unreceive | cancel
//
// TEN MINUTES (MESITA-5236): a ticket ends at deadline_at (created + 10 min),
// never moved. Every bad ending goes through endTicket → pay_bill_end:
//
//   open ─send─▶ sent ─Pay─▶ accepted ─Receive─▶ paid
//    │  ◀─fix──  │ ⇅ declined     │
//    └───────────┴───────────────┴──▶ ended { guest ✕ | waiter ✕ | timer | left:<side> }
//
//   open / sent / declined  one locked update: status cancelled + ended_by
//   accepted                release the attempt first, then write ended_by
//                           (status stays 'accepted': the table ties it to attempt_id)
//   confirming              never ended: a payment going through finishes
//
// pay_bills is the proposal only. Once accepted, guest_pay_attempts is the
// truth (guest-attempt.ts), and billState derives the state from it.
// The waiter reads the guest's photo and first name (MESITA-4878) and, from the
// moment the bill is sent, what to collect and the credits this bill uses (Pato,
// MESITA-4889: "Build it"): they may tap first. Never the cashback.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { MAX_PAYMENT_INPUT_CENTS } from "./money.ts";
import { isUuid } from "./place-id.ts";
import { isProofToken, mintProofToken, payCodeUrl } from "./proof.ts";
import { type AttemptRow, endAttempt, readAttemptById } from "./guest-attempt.ts";
import { callTabRpc } from "./tab.ts";
import { readWalletPlaces } from "./wallet.ts";
import { staffDeviceHash } from "./staff.ts";
import { checkWaiterToken, readWaiter, WAITER_TOKEN_MAX, waiterOfToken } from "./waiter-code.ts";

/** A ticket's whole life (MESITA-5236). The older names stay for callers
 *  that still pass a window; the database ignores it now. */
export const TICKET_MIN = 10;
export const BILL_ANSWER_MIN = TICKET_MIN;
export const BILL_PAY_MIN = TICKET_MIN;

export type BillStatus = "open" | "sent" | "accepted" | "declined" | "cancelled" | "expired";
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
  attempt_id: string | null;
  expires_at: string;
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
  /** MESITA-5230: each side's last poll (stamped at most every 10 s). */
  guest_seen_at?: string | null;
  waiter_seen_at?: string | null;
};

export type EndedBy = "guest" | "waiter" | "timer";
/** Who ends a ticket through endTicket. */
export type EndBy = EndedBy | "left:guest" | "left:waiter";

const BILL_COLUMNS =
  "id, consumer_id, place_id, livemode, currency, status, version, bill_cents, tip_cents, quote, attempt_id, expires_at, updated_at, received_version, took_cents, left_by, deadline_at, ended_by, not_mine, guest_seen_at, waiter_seen_at";

type AttemptFacts = Pick<AttemptRow, "status" | "charging_at" | "end_reason" | "expires_at" | "tab_id"> & { ending_at?: string | null; needs_review_at?: string | null };

type StateFacts = Pick<BillRow, "status" | "deadline_at"> & Partial<Pick<BillRow, "ended_by" | "left_by" | "not_mine">>;

/** One truth: the bill until Accept, the attempt after. A ticket past its
 *  clock reads `expired` ("Time ran out") even before the poll or the cron
 *  writes it; a ticket the timer ended reads `expired` too. Pure. */
export function billState(b: StateFacts, a: AttemptFacts | null, nowMs: number): BillState {
  const late = Date.parse(b.deadline_at) <= nowMs;
  if (b.status === "accepted") {
    if (!a) return "expired";
    if (a.status === "closed") return "paid";
    if (a.charging_at && a.status !== "released") return "confirming";
    if (b.ended_by === "timer") return "expired";
    if (b.ended_by || b.left_by) return "cancelled";
    if (a.status === "released") return a.end_reason === "expired" ? "expired" : "cancelled";
    if (a.ending_at) return "cancelled";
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

const view = (b: BillRow, a: AttemptFacts | null, nowMs: number) => ({
  id: b.id,
  state: billState(b, a, nowMs),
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
  checking: billState(b, a, nowMs) === "confirming" && !!a?.needs_review_at,
});

/** Quiet this long and the other phone gets a line (MESITA-5271). */
export const QUIET_SHOWN_SECONDS = 20;

/** THE OTHER PHONE IS QUIET (Pato, MESITA-5271: both screens say it before the
 *  kill). The twin of pay_bill_seen's rules, read from the viewer's side: the
 *  viewer's own poll is what ends the ticket for the other side, so it is the
 *  viewer who is told. Null when the other side is not watched now (not their
 *  turn) or has polled within QUIET_SHOWN_SECONDS. `closes_in_s` can be up to
 *  10 s early (stamps are throttled), so the screens say "about". Pure. */
export function otherQuiet(
  b: Pick<BillRow, "status" | "version" | "received_version" | "updated_at" | "deadline_at" | "ended_by" | "left_by" | "guest_seen_at" | "waiter_seen_at">,
  a: AttemptFacts | null,
  viewer: "guest" | "waiter",
  nowMs: number,
): { quiet_s: number; closes_in_s: number } | null {
  if (!["open", "sent", "declined", "accepted"].includes(b.status) || b.ended_by || b.left_by) return null;
  if (b.status === "accepted" && (!a || !["opening", "due"].includes(a.status) || a.charging_at)) return null;
  // Before Send (and while a decline is fixed) only the waiter is watched.
  if (viewer === "waiter" && (b.status === "open" || b.status === "declined")) return null;
  // A side that gave its half may put the phone away.
  if (viewer === "waiter" && b.status === "accepted") return null;
  if (viewer === "guest" && b.received_version !== null && b.received_version === b.version) return null;
  const seen = viewer === "guest" ? b.waiter_seen_at : b.guest_seen_at;
  const changed = Date.parse(b.updated_at);
  const otherAt = Math.max(seen ? Date.parse(seen) : changed, changed);
  const quiet = Math.floor((nowMs - otherAt) / 1000);
  if (!Number.isFinite(quiet) || quiet < QUIET_SHOWN_SECONDS) return null;
  const closesIn = Math.max(goneSeconds(viewer) - quiet, 0);
  // The 10-minute clock ends it first: the screens show that clock instead.
  const clockLeft = Math.floor((Date.parse(b.deadline_at) - nowMs) / 1000);
  if (Number.isFinite(clockLeft) && clockLeft <= closesIn) return null;
  return { quiet_s: quiet, closes_in_s: closesIn };
}

/** The guest's read: every number they accept. Pure. */
export function guestBillView(b: BillRow, a: AttemptFacts | null, nowMs: number) {
  return {
    ...view(b, a, nowMs),
    quote: b.status === "open" ? null : b.quote,
    attempt_id: b.attempt_id,
    tab_id: a?.tab_id ?? null,
    other_quiet: otherQuiet(b, a, "guest", nowMs),
  };
}

/** The waiter's read: what to collect and why, from the moment it is sent
 *  (MESITA-4889). Never the cashback. Pure. */
export function staffBillView(b: BillRow, a: AttemptFacts | null, nowMs: number) {
  const q = b.status === "accepted" || b.status === "sent" ? b.quote : null;
  return {
    ...view(b, a, nowMs),
    credit_cents: q?.credit_cents ?? 0,
    outside_bill_cents: q?.outside_bill_cents ?? null,
    outside_cents: q?.outside_cents ?? null,
    other_quiet: otherQuiet(b, a, "waiter", nowMs),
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

/** What a waiter code is typed on: the guest's QR, or a bill (MESITA-4833). */
export function readSignInBy(b: Record<string, unknown>): { kind: "token"; token: string } | { kind: "bill"; billId: string } | null {
  if (b.bill_id !== undefined) return isUuid(b.bill_id) ? { kind: "bill", billId: b.bill_id } : null;
  return isProofToken(b.token) ? { kind: "token", token: b.token } : null;
}

export function readCents(v: unknown, min: number): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= MAX_PAYMENT_INPUT_CENTS ? v : null;
}

// ── Staff ───────────────────────────────────────────────────────────────────

/** The waiter whose current token this is, at this place, or null:
 *  staff_code_needed. Answers the phone's hash (kept on the bill) too. */
export async function billStaff(
  admin: SupabaseClient,
  serviceKey: string,
  body: Record<string, unknown>,
  nowMs: number,
): Promise<{ placeId: string; keyHash: string; waiterId: string; waiterName: string | null } | null> {
  const { place_id: placeId, staff_token: token } = body;
  if (!isUuid(placeId) || typeof token !== "string" || token.length > WAITER_TOKEN_MAX) return null;
  const waiterId = waiterOfToken(token);
  const waiter = waiterId ? await readWaiter(admin, waiterId) : null;
  if (!waiter || waiter.placeId !== placeId) return null;
  const key = await checkWaiterToken(serviceKey, waiter, token, nowMs);
  return key ? { placeId, keyHash: await staffDeviceHash(key.jti), waiterId: waiter.id, waiterName: waiter.name } : null;
}

// ── The database ────────────────────────────────────────────────────────────

/** What the waiter is typing now (MESITA-4883): display only. */
export const TYPING_STEPS = ["bill", "tip", "code"] as const;
export type Typing = {
  bill_cents: number;
  tip_cents: number;
  step: (typeof TYPING_STEPS)[number];
  /** MESITA-5290: scan + 10 min, the counter both phones run before the code. */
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

export async function readTyping(admin: SupabaseClient, consumerId: string, nowMs: number): Promise<{ typing: Typing | null; closed: boolean }> {
  const { data, error } = await admin.from("pay_guest_codes").select("draft_bill_cents, draft_tip_cents, draft_step, draft_at, scanned_at, closed_at").eq("consumer_id", consumerId).maybeSingle();
  if (error) throw new Error(`pay_guest_codes_draft: ${error.message}`);
  const row = data as (DraftRow & { closed_at: string | null }) | null;
  return { typing: typingOf(row, nowMs), closed: row?.closed_at != null };
}

export async function readBill(admin: SupabaseClient, id: string): Promise<BillRow | null> {
  const { data, error } = await admin.from("pay_bills").select(BILL_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`pay_bills_read: ${error.message}`);
  return (data as BillRow | null) ?? null;
}

export async function readBillAttempt(admin: SupabaseClient, b: BillRow): Promise<AttemptRow | null> {
  return b.attempt_id ? await readAttemptById(admin, b.attempt_id) : null;
}

/** The bill a guest's screen should show: the newest that is not over. */
export async function readGuestActiveBill(
  admin: SupabaseClient,
  consumerId: string,
  livemode: boolean,
  nowMs: number,
): Promise<{ bill: BillRow; attempt: AttemptRow | null } | null> {
  const { data, error } = await admin.from("pay_bills").select(BILL_COLUMNS)
    .eq("consumer_id", consumerId).eq("livemode", livemode)
    .in("status", ["open", "sent", "declined", "accepted"])
    .gte("updated_at", new Date(nowMs - 2 * 60 * 60_000).toISOString())
    .order("updated_at", { ascending: false }).limit(10);
  if (error) throw new Error(`pay_bills_active: ${error.message}`);
  let typing: { bill: BillRow; attempt: AttemptRow | null } | null = null;
  for (const bill of (data ?? []) as BillRow[]) {
    const attempt = await readBillAttempt(admin, bill);
    const s = billState(bill, attempt, nowMs);
    if (s === "sent" || s === "accepted" || s === "confirming" || s === "declined") return { bill, attempt };
    if (s === "open") typing ??= { bill, attempt };
  }
  return typing;
}

// ── A dropped handshake (MESITA-5230) ───────────────────────────────────────
// Pato, 2026-11-29: "if someone disconnects during handshake, then terminate
// ticket, send notification, is okay". Each poll stamps its side; a bill sent
// or accepted whose other side has been silent this long ends. A hidden page
// stops polling, so this is also a locked phone: a minute is the slack.
export const GONE_SECONDS = 60;
/** THE GUEST GETS MORE SLACK (Pato, MESITA-5271: "if the guest disconnects be
 *  more tolerant than if the waiter disconnects"): a guest looks for cash,
 *  takes a call, loses signal at the table; a waiter is working the ticket.
 *  A silent waiter ends it in a minute, a silent guest in three. */
export const GUEST_GONE_SECONDS = 180;

/** How long the OTHER side may be silent before `side`'s poll ends the
 *  ticket: the waiter's poll judges the guest, the guest's the waiter. Pure. */
export function goneSeconds(side: "guest" | "waiter"): number {
  return side === "waiter" ? GUEST_GONE_SECONDS : GONE_SECONDS;
}

/** Stamps `side` on the bill; when the other side is gone or the clock ran
 *  out, ends the ticket through endTicket. Returns the bill as it now stands.
 *  Never throws on the ending: a failed end leaves it for the next poll. */
export async function seeBill(admin: SupabaseClient, b: BillRow, side: "guest" | "waiter"): Promise<BillRow> {
  if (!["open", "sent", "declined", "accepted"].includes(b.status) || b.ended_by || b.left_by) return b;
  const r = await callTabRpc(admin, "pay_bill_seen", { p_bill_id: b.id, p_side: side, p_gone_seconds: goneSeconds(side) });
  const left = r.ok === true && (r.left === "guest" || r.left === "waiter") ? r.left : null;
  const by: EndBy | null = r.ok === true && r.deadline_passed === true ? "timer" : left ? `left:${left}` : null;
  if (!by) return b;
  try {
    await endTicket(admin, null, b, by);
  } catch (err) {
    console.error(`[pay-bill] see ${b.id}: ${err instanceof Error ? err.message : String(err)}`);
  }
  return (await readBill(admin, b.id)) ?? b;
}

export type EndResult =
  | { ok: true; outcome: "ended" | "already"; endedBy: EndedBy | null; leftBy: "guest" | "waiter" | null }
  | { ok: false; code: "paid" | "confirming" | "live" | "forbidden" | "gone" | "try_again" | "bad_request"; tabId?: string | null };

const REASON: Record<EndBy, "cancelled" | "rejected" | "expired"> = {
  guest: "cancelled",
  waiter: "rejected",
  timer: "expired",
  "left:guest": "cancelled",
  "left:waiter": "cancelled",
};

/** THE ONE DOOR that ends a ticket (MESITA-5236): either side's ✕, the timer
 *  and a silent side. Three shapes, by pay_bill_end's answer:
 *    ended / already   one locked update did it (or it was over)
 *    release           accepted: release the attempt, then write who ended it
 *    refusals          paid · confirming (a payment going through) · live
 *  A fresh ending logs one line and tells the guest (not for their own ✕).
 *  `scope` names the caller for pay_bill_end's checks. */
export async function endTicket(
  admin: SupabaseClient,
  stripe: Parameters<typeof endAttempt>[1],
  b: BillRow,
  by: EndBy,
  scope: { placeId?: string; consumerId?: string } = {},
): Promise<EndResult> {
  const call = () =>
    callTabRpc(admin, "pay_bill_end", {
      p_bill_id: b.id,
      p_by: by,
      p_place_id: scope.placeId ?? (by === "guest" ? null : b.place_id),
      p_consumer_id: scope.consumerId ?? (by === "guest" ? b.consumer_id : null),
    });
  let r = await call();
  if (r.ok === true && r.outcome === "release" && typeof r.attempt_id === "string") {
    const out = await endAttempt(admin, stripe, r.attempt_id, REASON[by], { placeId: b.place_id, source: `end:${by}` });
    if (!out.ok) {
      // The race with Receive: the attempt closed first, so it is paid.
      if (out.code === "already_final") {
        const a = await readAttemptById(admin, r.attempt_id);
        if (a?.status === "closed") return { ok: false, code: "paid", tabId: a.tab_id };
      }
      if (out.code === "charging") return { ok: false, code: "confirming" };
      if (out.code !== "already_final") return { ok: false, code: "try_again" };
    }
    // THE REASON IS KEPT (MESITA-5274): the hold is already released, so the
    // write of who ended it is tried twice; a failure left for the cron's
    // orphan sweep, never recorded as "time ran out".
    try {
      r = await call();
    } catch {
      r = await call();
    }
  }
  if (r.ok !== true) {
    const code = String(r.code ?? "gone");
    return { ok: false, code: (["paid", "confirming", "live", "forbidden", "gone", "bad_request"].includes(code) ? code : "try_again") as "gone", tabId: (r.tab_id as string | null | undefined) ?? null };
  }
  if (r.outcome === "release") return { ok: false, code: "try_again" };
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
 *  per bill (the unique key). Words: a failed write is logged, never fails. */
async function tellGuest(admin: SupabaseClient, b: BillRow, by: Exclude<EndBy, "guest">) {
  const places = await readWalletPlaces(admin, [b.place_id]);
  const place = places.ok ? places.places.get(b.place_id) : undefined;
  const { error } = await admin.from("consumer_notifications").insert({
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
 *  phone is left to poll. The waiter is checked first (its 60 s run out first).
 *  A ticket whose clock ran out is the timer's, not a silence. Pure. */
export function silentSide(
  b: Parameters<typeof otherQuiet>[0],
  a: AttemptFacts | null,
  nowMs: number,
): "guest" | "waiter" | null {
  if (otherQuiet(b, a, "guest", nowMs)?.closes_in_s === 0) return "waiter";
  if (otherQuiet(b, a, "waiter", nowMs)?.closes_in_s === 0) return "guest";
  return null;
}

/** THE SILENT SWEEP (MESITA-5273): with both phones gone nobody polls, so a
 *  side silent past its limit was ended only by the 10-minute clock. The cron
 *  ends it as that side leaving, through endTicket, so the hold comes back
 *  minutes sooner and the guest is told why. Only tickets unchanged for a
 *  minute are read. */
export async function sweepSilentBills(admin: SupabaseClient, livemode: boolean, nowMs = Date.now()): Promise<{ ended: number; failed: number }> {
  const { data, error } = await admin.from("pay_bills").select(BILL_COLUMNS)
    .eq("livemode", livemode).in("status", ["open", "sent", "declined", "accepted"])
    .is("ended_by", null).is("left_by", null)
    .gt("deadline_at", new Date(nowMs).toISOString())
    .lte("updated_at", new Date(nowMs - GONE_SECONDS * 1000).toISOString())
    .order("updated_at", { ascending: true }).limit(200);
  if (error) throw new Error(`pay_bills_silent_sweep: ${error.message}`);
  let ended = 0, failed = 0;
  for (const b of (data ?? []) as BillRow[]) {
    try {
      const a = b.status === "accepted" ? await readBillAttempt(admin, b) : null;
      const side = silentSide(b, a, nowMs);
      if (!side) continue;
      const r = await endTicket(admin, null, b, `left:${side}`);
      if (r.ok && r.outcome === "ended") ended++;
      else if (!r.ok && r.code === "try_again") failed++;
    } catch (err) {
      failed++;
      console.error(`[pay-bill] silent sweep ${b.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { ended, failed };
}

/** Who ended a ticket whose hold was released but whose bill was never told
 *  (MESITA-5274), from the attempt's own reason. Pure. */
export function orphanEnder(endReason: string | null | undefined): EndBy | null {
  if (endReason === "rejected") return "waiter";
  if (endReason === "expired") return "timer";
  if (endReason === "cancelled") return "guest";
  return null;
}

/** THE ORPHAN SWEEP (MESITA-5274): an accepted ticket whose attempt is
 *  released but which never recorded who ended it (the second write failed)
 *  is finished from the attempt's reason, so both phones say why and the guest
 *  is told. */
export async function sweepOrphanBills(admin: SupabaseClient, livemode: boolean, nowMs = Date.now()): Promise<{ ended: number; failed: number }> {
  const { data, error } = await admin.from("pay_bills").select(BILL_COLUMNS)
    .eq("livemode", livemode).eq("status", "accepted")
    .is("ended_by", null).is("left_by", null)
    .lte("updated_at", new Date(nowMs - GONE_SECONDS * 1000).toISOString())
    .order("updated_at", { ascending: true }).limit(200);
  if (error) throw new Error(`pay_bills_orphan_sweep: ${error.message}`);
  let ended = 0, failed = 0;
  for (const b of (data ?? []) as BillRow[]) {
    try {
      const a = await readBillAttempt(admin, b);
      if (a?.status !== "released") continue;
      const by = orphanEnder(a.end_reason) ?? "timer";
      const r = await endTicket(admin, null, b, by);
      if (r.ok && r.outcome === "ended") ended++;
      else if (!r.ok && r.code === "try_again") failed++;
    } catch (err) {
      failed++;
      console.error(`[pay-bill] orphan sweep ${b.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { ended, failed };
}

/** The settle cron's sweep (MESITA-5236): live tickets of this universe past
 *  their clock end through endTicket, so the hold comes back and the guest is
 *  told even with both phones gone. Runs before sweepGuestAttempts. */
export async function sweepBills(admin: SupabaseClient, livemode: boolean, nowMs = Date.now()): Promise<{ ended: number; failed: number }> {
  const { data, error } = await admin.from("pay_bills").select(BILL_COLUMNS)
    .eq("livemode", livemode).in("status", ["open", "sent", "declined", "accepted"])
    .is("ended_by", null).is("left_by", null)
    .lte("deadline_at", new Date(nowMs).toISOString())
    .order("deadline_at", { ascending: true }).limit(200);
  if (error) throw new Error(`pay_bills_sweep: ${error.message}`);
  let ended = 0, failed = 0;
  for (const b of (data ?? []) as BillRow[]) {
    try {
      const r = await endTicket(admin, null, b, "timer");
      if (r.ok && r.outcome === "ended") ended++;
      else if (!r.ok && r.code === "try_again") failed++;
    } catch (err) {
      failed++;
      console.error(`[pay-bill] sweep ${b.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { ended, failed };
}

const REFUSALS: Record<string, [number, string]> = {
  code_gone: [404, "That code expired. Ask the guest to show their QR again."],
  gone: [404, "This bill is gone"],
  forbidden: [403, "This bill is for another place"],
  too_many: [409, "Too many bills for this guest. Wait a while."],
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
};

export function billRefusal(r: Record<string, unknown>): { status: number; body: Record<string, unknown> } {
  const code = typeof r.code === "string" ? r.code : "refused";
  const [status, error] = REFUSALS[code] ?? [409, "That did not go through. Try again."];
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
