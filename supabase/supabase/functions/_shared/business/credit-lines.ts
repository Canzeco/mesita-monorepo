// Credit lines (MESITA-5409): the shared request, response and error shapes,
// the catalog and the reads every credit-line EF uses.
// Mirrored by apps/web-business and apps/web-admin (credit-lines.ts there).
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
// acceptCreditLineRow for the owner's acceptance (MESITA-6751, an RPC).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { MESITA_FEE_BPS_VOUCHER } from "../wallet/money.ts";
import { type FxError, type FxRate, fxStore, fxSupported, localCents, rate4, usdRate } from "./fx.ts";
import type { NewLine } from "./credit-line-request.ts";
import { creditQuestionnaire, type Question, type QuestionnaireLanguage, questionnaireLanguage } from "./credit-questionnaire.ts";
import { moneyLabel } from "../core/money-label.ts";

/** US$1,000 · US$10,000 · US$100,000, in cents. Nothing else is requestable.
 *  MESITA-6354 took US$100,000 out; MESITA-6750 (Pato, MESITA-6702) put it
 *  back, opened by an approved US$10,000 line (sizeOpening). */
export const CREDIT_LINE_CATALOG_USD_CENTS = [100_000, 1_000_000, 10_000_000] as const;

/** The refusal for an amount outside the catalog, in English. */
export const NOT_IN_CATALOG_SENTENCE = "Pick US$1,000, US$10,000 or US$100,000";
/** The credit line terms an owner accepts today (MESITA-6751: at
 *  acceptance, no longer at the request). `credit-2026-12-2` (MESITA-5637): clause 4
 *  says what the ledger does, redeemed credit frees the oldest line first.
 *  `credit-2026-12` said newest first; it stays stored as signed and lines
 *  signed at it keep it. A new text is a new version in a migration. */
export const CREDIT_TERMS_VERSION = "credit-2026-12-2";
export const LEGACY_TERMS_VERSION = "legacy-2026-12";

export type CreditLineErrorCode =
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
  | "bad_request"
  | "not_found";

/** The error table (docs/credit-lines/request-a-credit-line.md): code → HTTP status and whether a retry may help. */
export const CREDIT_LINE_ERRORS: Record<CreditLineErrorCode, { status: number; retryable: boolean }> = {
  stripe_not_charging: { status: 409, retryable: false },
  // MESITA-5577: the Credit Account is not signed at the current terms version.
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
  bad_request: { status: 400, retryable: false },
  not_found: { status: 404, retryable: false },
};

export function creditLineError(code: CreditLineErrorCode, error: string, extra: Record<string, unknown> = {}): Response {
  return json({ ok: false, code, error, retryable: CREDIT_LINE_ERRORS[code].retryable, ...extra }, CREDIT_LINE_ERRORS[code].status);
}

export function fxErrorResponse(err: FxError): Response {
  return creditLineError(err.code, err.error, err.retry_after_s ? { retry_after_s: err.retry_after_s } : {});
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

/** pending · to_accept (approved, waiting for the owner, MESITA-6751) ·
 *  live (approved, accepted, not ended) · rejected · withdrawn · ended */
export type CreditLineState = "pending" | "to_accept" | "live" | "rejected" | "withdrawn" | "ended";
export type CreditLineKind = "signed" | "legacy" | "manual";

export type CreditLineView = {
  id: string;
  /** Position in the chain, 1 = oldest live line; null when not live. */
  seq: number | null;
  state: CreditLineState;
  kind: CreditLineKind;
  usd_cents: number | null;
  currency: string;
  local_cents: number;
  /** 4 decimals; null for legacy and manual lines. */
  fx_rate: string | null;
  fx_date: string | null;
  fx_source: CreditLineRow["fx_source"];
  fee_min_bps: number;
  fee_max_bps: number;
  fee_bps: number;
  terms_version: string;
  signed_at: string;
  signed_by_email: string | null;
  decided_at: string | null;
  decision_note: string | null;
  ended_at: string | null;
  end_note: string | null;
  accepted_at: string | null;
  accepted_by_email: string | null;
  used_cents: number;
  remaining_cents: number;
};

export function lineState(row: Pick<CreditLineRow, "status" | "ended_at" | "accepted_at">): CreditLineState {
  if (row.status === "approved") return row.ended_at ? "ended" : row.accepted_at ? "live" : "to_accept";
  return row.status;
}

export function lineKind(source: CreditLineRow["fx_source"]): CreditLineKind {
  return source === "legacy" ? "legacy" : source === "manual" ? "manual" : "signed";
}

/** What each live line holds, by line id (SQL: place_credit_line_chain). */
export type LineUse = ReadonlyMap<string, number>;

const byChainOrder = (a: CreditLineRow, b: CreditLineRow) =>
  a.signed_at < b.signed_at ? -1 : a.signed_at > b.signed_at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** Every line of a place as the screens read it. Only live lines in the
 *  place's currency are in the chain (seq, used, remaining). */
export function lineViews(rows: readonly CreditLineRow[], placeCurrency: string, use: LineUse): CreditLineView[] {
  const sorted = [...rows].sort(byChainOrder);
  const live = sorted.filter((r) => lineState(r) === "live" && r.currency === placeCurrency.toLowerCase());
  const seqOf = new Map(live.map((r, i) => [r.id, i]));
  return sorted.map((r) => {
    const i = seqOf.get(r.id);
    const u = i === undefined ? 0 : Math.min(Math.max(use.get(r.id) ?? 0, 0), Number(r.local_cents));
    return {
      id: r.id,
      seq: i === undefined ? null : i + 1,
      state: lineState(r),
      kind: lineKind(r.fx_source),
      usd_cents: r.usd_cents === null ? null : Number(r.usd_cents),
      // Stored lower case (MESITA-6213); the screens read ISO upper case.
      currency: r.currency.toUpperCase(),
      local_cents: Number(r.local_cents),
      fx_rate: r.fx_rate === null ? null : rate4(String(r.fx_rate)),
      fx_date: r.fx_date,
      fx_source: r.fx_source,
      fee_min_bps: r.fee_min_bps,
      fee_max_bps: r.fee_max_bps,
      fee_bps: r.fee_bps,
      terms_version: r.terms_version,
      signed_at: r.signed_at,
      signed_by_email: r.signed_by_email,
      decided_at: r.decided_at,
      decision_note: r.decision_note,
      ended_at: r.ended_at,
      end_note: r.end_note,
      accepted_at: r.accepted_at ?? null,
      accepted_by_email: r.accepted_by_email ?? null,
      used_cents: u,
      remaining_cents: i === undefined ? 0 : Number(r.local_cents) - u,
    };
  });
}

export async function readPlaceLines(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<CreditLineRow[]> {
  const { data, error } = await admin.from("place_credit_lines").select(CREDIT_LINE_COLUMNS)
    .eq("place_id", placeId).eq("livemode", livemode).order("signed_at", { ascending: true }).order("id", { ascending: true });
  if (error) throw new Error(`place_credit_lines: ${error.message}`);
  return (data ?? []) as CreditLineRow[];
}

/** What each live line of a place holds: the sum of the ledger links that
 *  drew on it or repaid it, the oldest line repaid first (MESITA-5590). */
export async function readLineUse(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<LineUse> {
  const { data, error } = await admin.rpc("place_credit_line_chain", { p_place_id: placeId, p_livemode: livemode });
  if (error) throw new Error(`place_credit_line_chain: ${error.message}`);
  return new Map(((data ?? []) as { line_id: string; used_cents: number | string }[]).map((r) => [r.line_id, Number(r.used_cents)]));
}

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
export function decisionNotice(row: DecisionRow): CreditDecisionNotice | null {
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

/** The place's newest unread decision in this livemode, or null. Rejects
 *  when the read fails (the caller answers null: no dot, no notice). */
export async function readUnreadDecision(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<CreditDecisionNotice | null> {
  const { data, error } = await admin.from("place_credit_lines")
    .select("id, status, fx_source, usd_cents, local_cents, currency, decision_note, decided_at, ended_at, decision_seen_at")
    .eq("place_id", placeId).eq("livemode", livemode)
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

export type FeeTerms = { min_bps: number; max_bps: number; fee_bps: number };

/** Mesita's fee as a new line records it: 0 %, a range of 0 % to 0 %
 *  (MESITA_FEE_BPS_VOUCHER; the fee is locked, docs/pricing/mesitas-fee.md).
 *  Kept async so its callers do not move. */
export function readFeeTerms(_admin?: SupabaseClient): Promise<FeeTerms> {
  return Promise.resolve({ min_bps: MESITA_FEE_BPS_VOUCHER, max_bps: MESITA_FEE_BPS_VOUCHER, fee_bps: MESITA_FEE_BPS_VOUCHER });
}

export type CreditTerms = { version: string; text: string; sha256: string };

export async function readCreditTerms(admin: SupabaseClient, version = CREDIT_TERMS_VERSION): Promise<CreditTerms> {
  const { data, error } = await admin.from("credit_terms").select("version, text, sha256").eq("version", version).maybeSingle();
  if (error) throw new Error(`credit_terms: ${error.message}`);
  if (!data) throw new Error(`credit_terms: no version ${version}`);
  return data as CreditTerms;
}

/** One catalog option as the request box previews it. */
export type CatalogOption = { usd_cents: number; local_cents: number };

export type CreditLineCatalog = {
  currency: string;
  supported: boolean;
  /** Today's rate, or null with fx_error when it cannot be read. */
  fx: { rate: string; rate_date: string; source: FxRate["source"] } | null;
  fx_error: { code: FxError["code"]; error: string; retry_after_s?: number } | null;
  options: CatalogOption[];
  fee: FeeTerms;
  terms: { version: string; text: string };
};

export function catalogOptions(rate: string): CatalogOption[] {
  return CREDIT_LINE_CATALOG_USD_CENTS.map((usd) => ({ usd_cents: usd, local_cents: localCents(usd, rate) }));
}

/** Why a catalog size is closed (MESITA-5956), the code the console reads
 *  its sentence by, in the owner's language: `needs_smaller` (the size below
 *  must be approved first, `needs_usd_cents` names it) or `lines_unread`
 *  (the place's lines could not be read). */
export type ClosedCode = "needs_smaller" | "lines_unread";

/** A catalog option as business-payments-get answers it (MESITA-5686):
 *  open or closed by sizeOpening, with why a closed one is closed as a code
 *  (`closed_code`) and as the server's English sentence (`closed_reason`,
 *  for an older console and whoever reads the wire). */
export type CatalogOptionView = CatalogOption & {
  open: boolean;
  needs_usd_cents: number | null;
  closed_code: ClosedCode | null;
  closed_reason: string | null;
};

/** Marks each option by the place's lines of this livemode. `lines` null
 *  (the read failed): every size above the first reads closed with a reload
 *  sentence; the door still decides by its own read. */
export function markCatalogOptions(options: readonly CatalogOption[], lines: readonly SizeHistoryLine[] | null): CatalogOptionView[] {
  return options.map((o) => {
    if (lines === null) {
      const first = o.usd_cents === CREDIT_LINE_CATALOG_USD_CENTS[0];
      return first
        ? { ...o, open: true, needs_usd_cents: null, closed_code: null, closed_reason: null }
        : { ...o, open: false, needs_usd_cents: null, closed_code: "lines_unread", closed_reason: "Couldn't read your credit lines. Reload the page." };
    }
    const s = sizeOpening(lines, o.usd_cents);
    return s.open
      ? { ...o, open: true, needs_usd_cents: null, closed_code: null, closed_reason: null }
      : {
        ...o,
        open: false,
        needs_usd_cents: s.needs_usd_cents,
        closed_code: "needs_smaller",
        closed_reason: sizeClosedSentence(o.usd_cents, s.needs_usd_cents),
      };
  });
}

/** The request box's preview: today's rate and each catalog amount at it. */
export async function readCatalog(admin: SupabaseClient, currency: string): Promise<CreditLineCatalog> {
  const cur = currency.toUpperCase();
  const [fx, fee, terms] = await Promise.all([
    fxSupported(cur) ? usdRate(fxStore(admin), cur) : Promise.resolve(null),
    readFeeTerms(admin),
    readCreditTerms(admin),
  ]);
  return {
    currency: cur,
    supported: fxSupported(cur),
    fx: fx && fx.ok ? { rate: fx.rate, rate_date: fx.rate_date, source: fx.source } : null,
    fx_error: fx && !fx.ok ? { code: fx.code, error: fx.error, ...(fx.retry_after_s ? { retry_after_s: fx.retry_after_s } : {}) } : null,
    options: fx && fx.ok ? catalogOptions(fx.rate) : [],
    fee,
    terms: { version: terms.version, text: terms.text },
  };
}

/** The questionnaire as a place that sells in `currency` reads it
 *  (MESITA-5651): the sales ranges in the one money format, "MX$100,000" for
 *  MXN, "US$100,000" for USD. The list business-payments-get answers and the
 *  one a new request is checked against. In the owner's language (MESITA-5955). */
export function creditQuestions(currency: string, lang: QuestionnaireLanguage = "en"): readonly Question[] {
  return creditQuestionnaire((wholeUnits) => moneyLabel(wholeUnits * 100, currency), lang);
}

/** A request's body, read: { place_id, request_id, usd_cents, fx_date,
 *  terms_version, questionnaire }. `answers` is the body's `questionnaire` as
 *  it came (null with none), unchecked: requestCreditLine compares a replay
 *  with the stored row first and checks only a new request against the list
 *  (MESITA-5651). `terms_version` is the version of the text the owner was
 *  shown (MESITA-5849), null when the body names none: a new request is
 *  stored only when it names the current version. `lang` is the console's
 *  language (MESITA-5955): the questionnaire's refusals read in it; English
 *  when the body names none. The stored words are English (MESITA-5956). */
export type CreditLineRequest = {
  request_id: string;
  usd_cents: number;
  fx_date: string | null;
  terms_version: string | null;
  answers?: unknown;
  lang?: QuestionnaireLanguage;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseCreditLineRequest(
  body: Record<string, unknown>,
): CreditLineRequest | { code: CreditLineErrorCode; error: string; extra?: Record<string, unknown> } {
  const requestId = body.request_id;
  if (typeof requestId !== "string" || !UUID.test(requestId)) return { code: "bad_request", error: "request_id must be a uuid" };
  const usd = body.usd_cents;
  if (typeof usd !== "number" || !Number.isInteger(usd)) return { code: "amount_not_in_catalog", error: NOT_IN_CATALOG_SENTENCE };
  const fxDate = body.fx_date;
  if (fxDate !== undefined && fxDate !== null && (typeof fxDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(fxDate))) {
    return { code: "bad_request", error: "fx_date must be YYYY-MM-DD" };
  }
  const terms = body.terms_version;
  if (terms !== undefined && terms !== null && (typeof terms !== "string" || terms.length === 0 || terms.length > 64)) {
    return { code: "bad_request", error: "terms_version must be a terms version" };
  }
  return {
    request_id: requestId.toLowerCase(),
    usd_cents: usd,
    fx_date: (fxDate as string | null | undefined) ?? null,
    terms_version: (terms as string | null | undefined) ?? null,
    answers: body.questionnaire ?? null,
    lang: questionnaireLanguage(body.lang),
  };
}

export function inCatalog(usdCents: number): boolean {
  return (CREDIT_LINE_CATALOG_USD_CENTS as readonly number[]).includes(usdCents);
}

// ── The order of sizes (MESITA-5686, Genesis A2) ────────────────────────
// A place requests US$1,000 first, then US$10,000, then US$100,000. A size
// opens once the place holds an approved catalog line of the size below it:
// a line it requested at a catalog amount (fx_source ecb or identity) that
// Mesita approved and the owner accepted (MESITA-6751), live or ended since
// (the place had it). A carried-over or
// granted line (legacy, manual) opens nothing. Several lines of one size are
// legal, so a size held is still open. The caller passes the lines of one
// livemode: a test-mode line never opens a live size. This is the one rule:
// the request door refuses by it and business-payments-get marks the
// catalog by it, so the dialog never computes it.

/** The fields of a line the rule reads. */
export type SizeHistoryLine = Pick<CreditLineRow, "usd_cents" | "status" | "fx_source" | "accepted_at">;

export type SizeOpening = { open: true } | { open: false; needs_usd_cents: number };

/** Whether `usdCents` (a catalog size) is open to a place with these lines. */
export function sizeOpening(lines: readonly SizeHistoryLine[], usdCents: number): SizeOpening {
  const i = (CREDIT_LINE_CATALOG_USD_CENTS as readonly number[]).indexOf(usdCents);
  if (i <= 0) return { open: true };
  const below = CREDIT_LINE_CATALOG_USD_CENTS[i - 1];
  // On purpose, an ended line counts as held (MESITA-5895 note): ending a line
  // sets ended_at and leaves status approved, and a place that once held the
  // smaller size has shown it can carry it. Do not add an ended_at filter.
  const held = lines.some((l) =>
    l.status === "approved" && !!l.accepted_at && (l.fx_source === "ecb" || l.fx_source === "identity") &&
    Number(l.usd_cents) === below
  );
  return held ? { open: true } : { open: false, needs_usd_cents: below };
}

/** A closed size's sentence in English: the size_locked refusal's `error`
 *  and the option's `closed_reason`. The console says it in the owner's
 *  language from the code and needs_usd_cents (MESITA-5956). */
export function sizeClosedSentence(usdCents: number, needsUsdCents: number): string {
  return `${moneyLabel(usdCents, "USD")} opens once Mesita approves a ${moneyLabel(needsUsdCents, "USD")} line`;
}

/** Admin › Offers' fee inputs (MESITA-5409): each optional (absent keeps the
 *  saved one), 0 ≤ min ≤ current ≤ max ≤ 2000 bps (20 %). out_of_range names
 *  the field and the bounds it must sit in. */
export function readFeeInput(
  body: Record<string, unknown>,
  saved: FeeTerms,
): { ok: true; fee: FeeTerms; changed: boolean } | { ok: false; code: "out_of_range"; field: string; min: number; max: number; error: string } {
  const pick = (k: string, fallback: number): number | null => {
    const v = body[k];
    if (v === undefined || v === null) return fallback;
    return typeof v === "number" && Number.isInteger(v) ? v : null;
  };
  const min = pick("voucher_fee_min_bps", saved.min_bps);
  const max = pick("voucher_fee_max_bps", saved.max_bps);
  const fee = pick("voucher_fee_bps", saved.fee_bps);
  const bad = (field: string, lo: number, hi: number) => ({
    ok: false as const, code: "out_of_range" as const, field, min: lo, max: hi,
    error: "Current must be between min and max; max ≤ 20%",
  });
  if (min === null || min < 0 || min > 2000) return bad("voucher_fee_min_bps", 0, 2000);
  if (max === null || max < min || max > 2000) return bad("voucher_fee_max_bps", min, 2000);
  if (fee === null || fee < min || fee > max) return bad("voucher_fee_bps", min, max);
  const next = { min_bps: min, max_bps: max, fee_bps: fee };
  return { ok: true, fee: next, changed: min !== saved.min_bps || max !== saved.max_bps || fee !== saved.fee_bps };
}

// ── The owner accepts (MESITA-6751, Pato in MESITA-6702) ────────────────
// The Credit Account is the one signature. After Mesita approves a request,
// the owner accepts the amount with one recorded click; the day's ECB rate,
// the local amount and the terms version are fixed on the row at that click,
// and only then is the line live (place_credit_line_accept, under the row
// lock; the guard trigger refuses any later change).

/** business-credit-line-accept's body, read: the line, and the rate date and
 *  terms version the owner was shown (null when the body names none). */
export type CreditLineAccept = { line_id: string; fx_date: string | null; terms_version: string | null };

export function parseCreditLineAccept(
  body: Record<string, unknown>,
): CreditLineAccept | { code: CreditLineErrorCode; error: string } {
  const lineId = body.line_id;
  if (typeof lineId !== "string" || !UUID.test(lineId)) return { code: "bad_request", error: "line_id must be a uuid" };
  const fxDate = body.fx_date;
  if (fxDate !== undefined && fxDate !== null && (typeof fxDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(fxDate))) {
    return { code: "bad_request", error: "fx_date must be YYYY-MM-DD" };
  }
  const terms = body.terms_version;
  if (terms !== undefined && terms !== null && (typeof terms !== "string" || terms.length === 0 || terms.length > 64)) {
    return { code: "bad_request", error: "terms_version must be a terms version" };
  }
  return {
    line_id: lineId.toLowerCase(),
    fx_date: (fxDate as string | null | undefined) ?? null,
    terms_version: (terms as string | null | undefined) ?? null,
  };
}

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
