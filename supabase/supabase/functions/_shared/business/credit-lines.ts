// Credit lines (MESITA-5409): the shared request, response and error shapes,
// the catalog and the reads every credit-line EF uses.
// Mirrored by apps/web-business and apps/web-admin (credit-lines.ts there).
// Split by role (MESITA-7051): the screens' view in credit-lines-views.ts,
// the catalog, fee and terms in credit-lines-catalog.ts, the body parsers in
// credit-lines-parse.ts; this file keeps the shapes, the errors and the writes.
//
// What a place reads as its balance limit (MESITA-7407) is stored here under
// the older name, credit line. The limit is the sum of the place's live rows
// (approved, accepted, not ended) in the current livemode and its currency
// (SQL: place_credit_limit_info). It only grows: a request names the new total
// (usd_cents) and its row holds the increase over the one before
// (raises_from_usd_cents, local_cents). Sending a request accepts the terms;
// once Mesita approves it and Stripe takes payments the server fixes the day's
// rate and the row is live (credit-line-go-live.ts). Balance issued draws on
// the oldest row with room (signed_at, then id) and a spend repays the oldest
// row that is owed; each ledger entry names its row (wallet_entry_lines,
// MESITA-5590), and what each holds is read from SQL (place_credit_line_chain).
//
// The one writer of place_credit_lines (MESITA-5448): insertCreditLine and
// withdrawCreditLine, markDecisionsSeen for the read stamp (MESITA-5737) and
// acceptCreditLineRow for going live (MESITA-6751, an RPC).
//
// TWO CAPACITIES (MESITA-7712). A row has a kind: "standard", the balance
// limit above, or "special", Future Sales capacity: room for credit Mesita pays the
// place for up front. Each kind is requested, decided and put live on its own
// and neither counts in the other's limit (SQL: place_credit_limit is the
// standard lines, place_special_limit the special ones). A caller that names
// no kind means standard, so every door answers as it did. A door that is
// handed a row of the other kind refuses it with kind_mismatch.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { NewLine } from "./credit-line-request.ts";
import { OPEN_ACCOUNT, OPEN_ACCOUNT_STATUS } from "./commerce-accounts.ts";

/** US$1,000 · US$10,000 · US$100,000, in cents. Nothing else is requestable.
 *  US$100,000 is only for a place already at US$10,000 (sizeOpening). */
export const CREDIT_LINE_CATALOG_USD_CENTS = [100_000, 1_000_000, 10_000_000] as const;

/** The refusal for an amount outside the catalog, in English. */
export const NOT_IN_CATALOG_SENTENCE = "Pick US$1,000, US$10,000 or US$100,000";
/** The balance limit terms an owner accepts by sending a request
 *  (MESITA-7407). Older versions stay stored as signed. A new text is a new
 *  version in a migration. */
export const CREDIT_TERMS_VERSION = "balance-2026-12";
/** MESITA-7712: the terms a Future Sales capacity request accepts. A placeholder
 *  text until a lawyer writes it (the migration that seeds it says so). */
export const SPECIAL_TERMS_VERSION = "special-2026-12";

/** MESITA-7712: the two capacities a line can be. */
export const CAPACITY_KINDS = ["standard", "special"] as const;
export type CapacityKind = typeof CAPACITY_KINDS[number];

/** A body's `kind`: absent (or null) is standard, so a caller written before
 *  kinds existed keeps working; anything else unknown is null, a bad_request. */
export function parseCapacityKind(value: unknown): CapacityKind | null {
  if (value === undefined || value === null) return "standard";
  return (CAPACITY_KINDS as readonly unknown[]).includes(value) ? value as CapacityKind : null;
}

/** A stored row's kind. A row read without the column is standard. */
export function capacityKindOf(row: { kind?: string | null }): CapacityKind {
  return row.kind === "special" ? "special" : "standard";
}

/** The terms version a request of this kind accepts. */
export function termsVersionOf(kind: CapacityKind): string {
  return kind === "special" ? SPECIAL_TERMS_VERSION : CREDIT_TERMS_VERSION;
}

/** The refusal for an unknown `kind`, in English. */
export const BAD_KIND_SENTENCE = "kind must be standard or special";
/** The sentence of kind_mismatch, for the owner and for staff. */
export const KIND_MISMATCH = "That request is of the other capacity. Send its own kind";

export type CreditLineErrorCode =
  | "stripe_not_charging"
  | "needs_contract"
  | "amount_not_in_catalog"
  | "size_locked"
  | "limit_not_higher"
  | "pending_exists"
  | "approved_waiting"
  | "not_owner"
  | "currency_unsupported"
  | "fx_unavailable"
  | "fx_stale"
  | "terms_changed"
  | "request_id_conflict"
  | "request_limit"
  | "not_pending"
  | "not_approved"
  | "currency_mismatch"
  | "note_required"
  | "bad_amount"
  | "commerce_account_terminated"
  | "needs_guarantor"
  | "kind_mismatch"
  | "bad_request"
  | "not_found";

/** The error table (docs/credit-lines/request-a-credit-line.md): code → HTTP status and whether a retry may help. */
/** The sentence of commerce_account_terminated, for the owner and for staff. */
export const COMMERCE_ACCOUNT_TERMINATED = "This Commerce account is terminated";
/** The sentence of needs_guarantor, for the owner and for staff (MESITA-7125). */
export const NEEDS_GUARANTOR = "The guarantor has not signed the Commerce account yet";

export const CREDIT_LINE_ERRORS: Record<CreditLineErrorCode, { status: number; retryable: boolean }> = {
  stripe_not_charging: { status: 409, retryable: false },
  // MESITA-5577: the Commerce account is not signed at the current terms version.
  needs_contract: { status: 409, retryable: false },
  amount_not_in_catalog: { status: 400, retryable: false },
  // MESITA-7407: US$100,000 asked for by a place not yet at US$10,000;
  // answers { needs_usd_cents }.
  size_locked: { status: 409, retryable: false },
  // MESITA-7407: the size is not above the limit the place already has;
  // answers { current_usd_cents }.
  limit_not_higher: { status: 409, retryable: false },
  pending_exists: { status: 409, retryable: false },
  // MESITA-7407: an approved limit waits for Stripe; a higher one is asked for
  // once it is live. Answers { line_id }.
  approved_waiting: { status: 409, retryable: false },
  not_owner: { status: 403, retryable: false },
  currency_unsupported: { status: 409, retryable: false },
  fx_unavailable: { status: 503, retryable: true },
  fx_stale: { status: 503, retryable: true },
  // MESITA-5849: the request names terms other than the current version (or
  // none); answers { terms_version: the current version }.
  terms_changed: { status: 409, retryable: true },
  request_id_conflict: { status: 409, retryable: false },
  // MESITA-5766: the place used this month's credit requests
  // (app_limits credit_requests_per_place_month); answers { retry_at }.
  request_limit: { status: 429, retryable: false },
  not_pending: { status: 409, retryable: false },
  not_approved: { status: 409, retryable: false },
  currency_mismatch: { status: 409, retryable: false },
  note_required: { status: 400, retryable: false },
  bad_amount: { status: 400, retryable: false },
  // MESITA-7123: the line's (or the place's) Commerce account is terminated.
  commerce_account_terminated: { status: 409, retryable: false },
  // MESITA-7125: the Commerce account's terms ask for a guarantor and none has
  // signed it beside the owner. No stored text asks for one today.
  needs_guarantor: { status: 409, retryable: false },
  // MESITA-7712: the caller named one kind (none means standard) and the row
  // is of the other; answers { kind: the row's }. Nothing was written.
  kind_mismatch: { status: 409, retryable: false },
  bad_request: { status: 400, retryable: false },
  not_found: { status: 404, retryable: false },
};

export function creditLineError(code: CreditLineErrorCode, error: string, extra: Record<string, unknown> = {}): Response {
  return json({ ok: false, code, error, retryable: CREDIT_LINE_ERRORS[code].retryable, ...extra }, CREDIT_LINE_ERRORS[code].status);
}

export type CreditLineRow = {
  id: string;
  place_id: string;
  livemode: boolean;
  request_id: string;
  usd_cents: number | null;
  currency: string;
  fx_rate: string | number | null;
  fx_date: string | null;
  fx_source: "ecb" | "identity" | "legacy" | "manual";
  local_cents: number;
  fee_min_bps: number;
  fee_max_bps: number;
  fee_bps: number;
  terms_version: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  signed_by_email: string | null;
  signed_at: string;
  decided_at: string | null;
  decision_note: string | null;
  ended_at: string | null;
  end_note: string | null;
  /** When the limit went live (null while it waits). */
  accepted_at: string | null;
  accepted_by_email: string | null;
  /** MESITA-7407: the limit the request started from, in US cents. */
  raises_from_usd_cents: number;
  /** MESITA-7712: standard or special; read it through capacityKindOf. */
  kind?: CapacityKind;
};

export const CREDIT_LINE_COLUMNS =
  "id, place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date, fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps, terms_version, status, signed_by_email, signed_at, decided_at, decision_note, ended_at, end_note, accepted_at, accepted_by_email, raises_from_usd_cents, kind";

/** Inserts a pending request (business-credit-line-request); 23505 on a unique index. */
export async function insertCreditLine(admin: SupabaseClient, placeId: string, row: NewLine) {
  return await admin.from("place_credit_lines").insert({ place_id: placeId, ...row })
    .select(CREDIT_LINE_COLUMNS).single();
}

/** pending → withdrawn (business-credit-line-withdraw); an empty list when it
 *  was not pending, or is not of `kind` (MESITA-7712: the door then reads the
 *  row and answers kind_mismatch). */
export async function withdrawCreditLine(admin: SupabaseClient, lineId: string, placeId: string, decidedBy: string, kind: CapacityKind = "standard") {
  return await admin.from("place_credit_lines")
    .update({ status: "withdrawn", decided_at: new Date().toISOString(), decided_by: decidedBy })
    .eq("id", lineId).eq("place_id", placeId).eq("status", "pending").eq("kind", kind)
    .select("id");
}

// ── The decision notice (MESITA-5737, Genesis A1 point 33) ──────────────
// A request Mesita approved or rejected is unread until someone who runs the
// place opens the page that shows it (Credit, or Onboard before the place is
// onboarded). One stamp per line, place_credit_lines.decision_seen_at, so it
// is the same on every device; the guard trigger lets it move once, null → a
// time, on a decided line only. A withdrawn or ended line, and a carried-over
// or granted one (no request), raises no notice.

/** The newest unread decision, as business-place-get answers it. */
export type CreditDecisionNotice = {
  line_id: string;
  decision: "approved" | "rejected";
  usd_cents: number | null;
  local_cents: number;
  currency: string;
  /** Mesita's reason on a rejection; null when none was written. */
  note: string | null;
  decided_at: string;
};

const DECIDED = ["approved", "rejected"] as const;

type DecisionRow = {
  id: string;
  status: string;
  fx_source: string;
  usd_cents: number | string | null;
  local_cents: number | string;
  currency: string;
  decision_note: string | null;
  decided_at: string | null;
  ended_at: string | null;
  decision_seen_at: string | null;
};

/** The notice for one row, or null when the row raises none. Pure. */
function decisionNotice(row: DecisionRow): CreditDecisionNotice | null {
  if (row.status !== "approved" && row.status !== "rejected") return null;
  if (row.decision_seen_at !== null || row.ended_at !== null || row.decided_at === null) return null;
  if (row.fx_source !== "ecb" && row.fx_source !== "identity") return null;
  return {
    line_id: row.id,
    decision: row.status,
    usd_cents: row.usd_cents === null ? null : Number(row.usd_cents),
    local_cents: Number(row.local_cents),
    currency: row.currency.toUpperCase(),
    note: row.status === "rejected" ? row.decision_note : null,
    decided_at: row.decided_at,
  };
}

/** The newest unread decision of the place's open Commerce account in this
 *  livemode, or null. Rejects
 *  when the read fails (the caller answers null: no dot, no notice).
 *  MESITA-7712: of one kind, standard unless asked; the notice the owner reads
 *  today is the balance limit's. */
export async function readUnreadDecision(admin: SupabaseClient, placeId: string, livemode: boolean, kind: CapacityKind = "standard"): Promise<CreditDecisionNotice | null> {
  const { data, error } = await admin.from("place_credit_lines")
    .select(`id, status, fx_source, usd_cents, local_cents, currency, decision_note, decided_at, ended_at, decision_seen_at, ${OPEN_ACCOUNT}`)
    .eq("place_id", placeId).eq(OPEN_ACCOUNT_STATUS, "open").eq("livemode", livemode).eq("kind", kind)
    .in("status", [...DECIDED]).in("fx_source", ["ecb", "identity"])
    .is("decision_seen_at", null).is("ended_at", null)
    .order("decided_at", { ascending: false }).order("id", { ascending: false })
    .limit(1);
  if (error) throw new Error(`place_credit_lines (unread decision): ${error.message}`);
  const row = ((data ?? []) as DecisionRow[])[0];
  return row ? decisionNotice(row) : null;
}

/** Stamps the decision the owner was shown, and every decision of the place
 *  in this livemode made at or before it, as read (business-credit-line-seen).
 *  A decision made after the page was drawn stays unread. Idempotent: a
 *  stamped line is not matched again, so two tabs or two devices write once.
 *  `not_found` when the line is not this place's, `not_decided` when it is
 *  pending or withdrawn.
 *  MESITA-7712: only decisions of the shown line's own kind are stamped, so
 *  reading the balance limit's decision never marks a Future Sales capacity one as
 *  read. `kind_mismatch` when the line is not of `kind`; nothing is stamped. */
export async function markDecisionsSeen(
  admin: SupabaseClient,
  placeId: string,
  livemode: boolean,
  lineId: string,
  kind: CapacityKind = "standard",
): Promise<{ ok: true; marked: number } | { ok: false; code: "not_found" | "not_decided" } | { ok: false; code: "kind_mismatch"; kind: CapacityKind }> {
  const { data: shown, error: readErr } = await admin.from("place_credit_lines").select("status, decided_at, kind")
    .eq("id", lineId).eq("place_id", placeId).eq("livemode", livemode).maybeSingle();
  if (readErr) throw new Error(`place_credit_lines (seen read): ${readErr.message}`);
  if (!shown) return { ok: false, code: "not_found" };
  const s = shown as { status: string; decided_at: string | null; kind?: string | null };
  if (capacityKindOf(s) !== kind) return { ok: false, code: "kind_mismatch", kind: capacityKindOf(s) };
  if (!(DECIDED as readonly string[]).includes(s.status) || !s.decided_at) return { ok: false, code: "not_decided" };
  const { data, error } = await admin.from("place_credit_lines")
    .update({ decision_seen_at: new Date().toISOString() })
    .eq("place_id", placeId).eq("livemode", livemode).eq("kind", kind)
    .in("status", [...DECIDED]).is("decision_seen_at", null)
    .lte("decided_at", s.decided_at)
    .select("id");
  if (error) throw new Error(`place_credit_lines (seen): ${error.message}`);
  return { ok: true, marked: (data ?? []).length };
}

// ── Going live (MESITA-7407) ───────────────────────────────────────────────
// The day's ECB rate and the local amount are fixed on the row once, under the
// row lock (place_credit_line_accept); the guard trigger refuses any later
// change. Who accepted is the owner who sent the request.

/** What place_credit_line_accept writes. */
export type AcceptWrite = {
  line_id: string;
  place_id: string;
  livemode: boolean;
  fx_rate: string;
  fx_date: string;
  fx_source: "ecb" | "identity";
  local_cents: number;
  terms_version: string;
  by: string;
  by_email: string | null;
  ip: string | null;
  user_agent: string | null;
};

export type AcceptWriteResult =
  | { ok: true; replay: boolean; limit_before_cents?: number; limit_after_cents?: number }
  | { ok: false; code: CreditLineErrorCode; status?: string };

/** Puts the approved row live (the RPC); throws when it cannot be asked. */
export async function acceptCreditLineRow(admin: SupabaseClient, w: AcceptWrite): Promise<AcceptWriteResult> {
  const { data, error } = await admin.rpc("place_credit_line_accept", {
    p_line_id: w.line_id,
    p_place_id: w.place_id,
    p_livemode: w.livemode,
    p_fx_rate: w.fx_rate,
    p_fx_date: w.fx_date,
    p_fx_source: w.fx_source,
    p_local_cents: w.local_cents,
    p_terms_version: w.terms_version,
    p_by: w.by,
    p_by_email: w.by_email,
    p_ip: w.ip,
    p_user_agent: w.user_agent,
  });
  if (error) throw new Error(`place_credit_line_accept: ${error.message}`);
  const r = (data ?? {}) as Record<string, unknown>;
  if (r.ok === true) {
    return {
      ok: true,
      replay: r.replay === true,
      ...(typeof r.limit_before_cents === "number" ? { limit_before_cents: r.limit_before_cents } : {}),
      ...(typeof r.limit_after_cents === "number" ? { limit_after_cents: r.limit_after_cents } : {}),
    };
  }
  const code = typeof r.code === "string" && r.code in CREDIT_LINE_ERRORS ? r.code as CreditLineErrorCode : "bad_request";
  return { ok: false, code, ...(typeof r.status === "string" ? { status: r.status } : {}) };
}
