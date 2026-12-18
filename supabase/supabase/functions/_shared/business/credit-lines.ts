// Credit lines (MESITA-5409): the shared request, response and error shapes,
// the catalog and the reads every credit-line EF uses.
// Mirrored by apps/web-business and apps/web-admin (credit-lines.ts there).
// Split by role (MESITA-7051): the screens' view in credit-lines-views.ts,
// the catalog, fee and terms in credit-lines-catalog.ts, the body parsers in
// credit-lines-parse.ts; this file keeps the shapes, the errors and the writes.
//
// A place's limit is the sum of its live lines (approved, accepted by the
// owner, not ended) in the current livemode and its currency (SQL:
// place_credit_limit_info). MESITA-6751: a request carries no signature;
// after Mesita approves it, the owner accepts the amount with one recorded
// click (business-credit-line-accept), and only then are the rate, the local
// amount and the terms fixed and the line live. Credit issued
// draws on the oldest line with room (signed_at, then id) and a spend repays
// the oldest line that is owed; each ledger entry names its line
// (wallet_entry_lines, MESITA-5590). What each line holds is read from SQL
// (place_credit_line_chain, through readLineUse): the rule lives there only.
//
// The one writer of place_credit_lines (MESITA-5448): insertCreditLine and
// withdrawCreditLine, markDecisionsSeen for the read stamp (MESITA-5737) and
// acceptCreditLineRow for the owner's acceptance (MESITA-6751, an RPC) and
// includeCreditLineRow for the line the Commerce agreement brings (MESITA-7239, an
// RPC).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { NewLine } from "./credit-line-request.ts";
import { OPEN_ACCOUNT, OPEN_ACCOUNT_STATUS } from "./commerce-accounts.ts";

/** US$1,000 · US$10,000 · US$100,000, in cents. Nothing else is requestable.
 *  MESITA-6354 took US$100,000 out; MESITA-6750 (Pato, MESITA-6702) put it
 *  back, opened by an approved US$10,000 line (sizeOpening). */
export const CREDIT_LINE_CATALOG_USD_CENTS = [100_000, 1_000_000, 10_000_000] as const;

/** The refusal for an amount outside the catalog, in English. */
export const NOT_IN_CATALOG_SENTENCE = "Pick US$1,000, US$10,000 or US$100,000";
/** The credit line terms an owner accepts today (MESITA-6751: signed at
 *  acceptance, not at the request). `credit-2026-12-2` (MESITA-5637): clause 4
 *  says what the ledger does, redeemed credit frees the oldest line first.
 *  `credit-2026-12` said newest first; it stays stored as signed and lines
 *  signed at it keep it. A new text is a new version in a migration. */
export const CREDIT_TERMS_VERSION = "credit-2026-12-2";

export type CreditLineErrorCode =
  | "requests_closed"
  | "stripe_not_charging"
  | "needs_contract"
  | "amount_not_in_catalog"
  | "size_locked"
  | "pending_exists"
  | "accept_pending"
  | "not_owner"
  | "currency_unsupported"
  | "fx_unavailable"
  | "fx_stale"
  | "rate_changed"
  | "terms_changed"
  | "request_id_conflict"
  | "bad_questionnaire"
  | "request_limit"
  | "not_pending"
  | "not_approved"
  | "currency_mismatch"
  | "note_required"
  | "bad_amount"
  | "commerce_account_terminated"
  | "needs_guarantor"
  | "bad_request"
  | "not_found";

/** The error table (docs/credit-lines/request-a-credit-line.md): code → HTTP status and whether a retry may help. */
/** The sentence of commerce_account_terminated, for the owner and for staff. */
export const COMMERCE_ACCOUNT_TERMINATED = "This Commerce account is terminated";
/** The sentence of needs_guarantor, for the owner and for staff (MESITA-7125). */
export const NEEDS_GUARANTOR = "The guarantor has not signed the Commerce agreement yet";

export const CREDIT_LINE_ERRORS: Record<CreditLineErrorCode, { status: number; retryable: boolean }> = {
  // MESITA-7239: the Commerce agreement brings its own US$10,000; asking for more
  // waits behind the flag credit_requests.
  requests_closed: { status: 409, retryable: false },
  stripe_not_charging: { status: 409, retryable: false },
  // MESITA-5577: the Commerce agreement is not signed at the current terms version.
  needs_contract: { status: 409, retryable: false },
  amount_not_in_catalog: { status: 400, retryable: false },
  // MESITA-5686: the size below this one was never approved for the place;
  // answers { needs_usd_cents }.
  size_locked: { status: 409, retryable: false },
  pending_exists: { status: 409, retryable: false },
  // MESITA-6751: an approved line is waiting for the owner to accept it; a
  // new request waits until it is accepted (or ended). Answers { line_id }.
  accept_pending: { status: 409, retryable: false },
  not_owner: { status: 403, retryable: false },
  currency_unsupported: { status: 409, retryable: false },
  fx_unavailable: { status: 503, retryable: true },
  fx_stale: { status: 503, retryable: true },
  rate_changed: { status: 409, retryable: true },
  // MESITA-5849: the request names terms other than the current version (or
  // none); answers { terms_version: the current version }.
  terms_changed: { status: 409, retryable: true },
  request_id_conflict: { status: 409, retryable: false },
  // MESITA-5598: an answer the questionnaire refuses, or a new request with
  // no answers (MESITA-5651); answers { field, reason }.
  bad_questionnaire: { status: 400, retryable: false },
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
  // MESITA-7125: the Commerce agreement's text asks for a guarantor and none has
  // signed it beside the owner. No stored text asks for one today.
  needs_guarantor: { status: 409, retryable: false },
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
  /** MESITA-6751: when the owner accepted the line (null while it waits). */
  accepted_at: string | null;
  accepted_by_email: string | null;
  /** MESITA-5598: the request's questionnaire as it was asked and answered
   *  (StoredQuestionnaire, read through storedQuestionnaire); null on a line
   *  sent without one. Never part of a CreditLineView. */
  questionnaire?: unknown;
};

export const CREDIT_LINE_COLUMNS =
  "id, place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date, fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps, terms_version, status, signed_by_email, signed_at, decided_at, decision_note, ended_at, end_note, accepted_at, accepted_by_email, questionnaire";

/** Inserts a pending request (business-credit-line-request); 23505 on a unique index. */
export async function insertCreditLine(admin: SupabaseClient, placeId: string, row: NewLine) {
  return await admin.from("place_credit_lines").insert({ place_id: placeId, ...row })
    .select(CREDIT_LINE_COLUMNS).single();
}

/** pending → withdrawn (business-credit-line-withdraw); an empty list when it was not pending. */
export async function withdrawCreditLine(admin: SupabaseClient, lineId: string, placeId: string, decidedBy: string) {
  return await admin.from("place_credit_lines")
    .update({ status: "withdrawn", decided_at: new Date().toISOString(), decided_by: decidedBy })
    .eq("id", lineId).eq("place_id", placeId).eq("status", "pending")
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
 *  when the read fails (the caller answers null: no dot, no notice). */
export async function readUnreadDecision(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<CreditDecisionNotice | null> {
  const { data, error } = await admin.from("place_credit_lines")
    .select(`id, status, fx_source, usd_cents, local_cents, currency, decision_note, decided_at, ended_at, decision_seen_at, ${OPEN_ACCOUNT}`)
    .eq("place_id", placeId).eq(OPEN_ACCOUNT_STATUS, "open").eq("livemode", livemode)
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
 *  pending or withdrawn. */
export async function markDecisionsSeen(
  admin: SupabaseClient,
  placeId: string,
  livemode: boolean,
  lineId: string,
): Promise<{ ok: true; marked: number } | { ok: false; code: "not_found" | "not_decided" }> {
  const { data: shown, error: readErr } = await admin.from("place_credit_lines").select("status, decided_at")
    .eq("id", lineId).eq("place_id", placeId).eq("livemode", livemode).maybeSingle();
  if (readErr) throw new Error(`place_credit_lines (seen read): ${readErr.message}`);
  if (!shown) return { ok: false, code: "not_found" };
  const s = shown as { status: string; decided_at: string | null };
  if (!(DECIDED as readonly string[]).includes(s.status) || !s.decided_at) return { ok: false, code: "not_decided" };
  const { data, error } = await admin.from("place_credit_lines")
    .update({ decision_seen_at: new Date().toISOString() })
    .eq("place_id", placeId).eq("livemode", livemode)
    .in("status", [...DECIDED]).is("decision_seen_at", null)
    .lte("decided_at", s.decided_at)
    .select("id");
  if (error) throw new Error(`place_credit_lines (seen): ${error.message}`);
  return { ok: true, marked: (data ?? []).length };
}

// ── The owner accepts (MESITA-6751, Pato in MESITA-6702) ────────────────
// The Commerce agreement is the one signature. After Mesita approves a request,
// the owner accepts the amount with one recorded click; the day's ECB rate,
// the local amount and the terms version are fixed on the row at that click,
// and only then is the line live (place_credit_line_accept, under the row
// lock; the guard trigger refuses any later change).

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

/** Fixes the accepted terms on the row (the RPC); throws when it cannot be asked. */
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

// ── The line the Commerce agreement brings (MESITA-7239, Pato 2026-12-17) ────
// One signature, US$10,000 of credit for the place at the ECB rate of that
// day, live at once: no request, no approval, no second click. One per
// Commerce account and mode (place_credit_line_include; the index
// place_credit_lines_one_included).

/** The size of the included line, in US cents. The database writes its own. */
export const INCLUDED_LINE_USD_CENTS = 1_000_000;

export type IncludeWrite = {
  place_id: string;
  livemode: boolean;
  /** null asks only whether the line is already there. */
  fx: { rate: string; rate_date: string; source: "ecb" | "identity" } | null;
  by: string;
  by_email: string | null;
  ip: string | null;
  user_agent: string | null;
};

/** The RPC's answer; `bad_request` with no rate = there is no line yet and
 *  nothing else stops it. Throws when it cannot be asked. */
export async function includeCreditLineRow(
  admin: SupabaseClient,
  w: IncludeWrite,
): Promise<{ ok: true; replay: boolean; line_id: string } | { ok: false; code: string }> {
  const { data, error } = await admin.rpc("place_credit_line_include", {
    p_place_id: w.place_id,
    p_livemode: w.livemode,
    p_fx_rate: w.fx?.rate ?? null,
    p_fx_date: w.fx?.rate_date ?? null,
    p_fx_source: w.fx?.source ?? null,
    p_by: w.by,
    p_by_email: w.by_email,
    p_ip: w.ip,
    p_user_agent: w.user_agent,
  });
  if (error) throw new Error(`place_credit_line_include: ${error.message}`);
  const r = (data ?? {}) as Record<string, unknown>;
  if (r.ok === true && typeof r.line_id === "string") return { ok: true, replay: r.replay === true, line_id: r.line_id };
  return { ok: false, code: typeof r.code === "string" ? r.code : "bad_request" };
}
