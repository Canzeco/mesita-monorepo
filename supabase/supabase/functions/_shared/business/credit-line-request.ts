// A place's credit line request (MESITA-5409).
//
// MESITA-6751 (Pato, MESITA-6702): the request carries no signature; the
// Commerce agreement is the one signature. The rate, the local amount and the
// terms version stored here are the preview the owner read when asking; the
// owner fixes them at acceptance, after Mesita approves
// (credit-line-accept.ts), and only then is the line live. While an approved
// line waits for the owner, a new request is accept_pending.
//
// The order is fixed: the request_id replay first (a replay returns the
// stored line; a changed payload is request_id_conflict), then the
// questionnaire, owner, Stripe,
// the Commerce agreement, catalog, size order, currency, one pending, the terms version, and
// the rate last. Pure
// over its deps so every guard is tested without a database
// (credit-line-request.test.ts).
//
// MESITA-5577 (Genesis A1): the onboarding order is the server's. Stripe and
// the Commerce agreement are the place's onboarding state (onboarding-state.ts),
// read by the caller; a request before the signature is needs_contract.
//
// MESITA-5598 (Genesis A3): a request carries the questionnaire's answers
// and stores them on its row with the other signed terms. They are part of
// the payload: a replayed request_id with other answers is
// request_id_conflict.
//
// MESITA-5651: the replay compares the answers as sent with the stored row
// and never reads today's question list, so a retry of a stored request
// answers its line after the list was edited. Only a new request is checked
// against the list, as the place's currency reads it, before every other
// guard; a new request with no answers is bad_questionnaire and stores nothing.
//
// MESITA-5849: a request names the terms version the owner was shown. A new
// request that names another version, or none, is terms_changed with the
// current version and stores nothing: a stored line's terms_version is
// always the text the owner read. A replay is answered before this check,
// so the retry of a stored request still answers its line after a bump.
//
// MESITA-5686: sizes open in order (sizeOpening in credit-lines-catalog.ts). Right
// after the catalog check, a size whose smaller size the place never held as
// an approved catalog line is size_locked with needs_usd_cents, and nothing
// is stored. A replay is answered before it, so a request stored before this
// rule still answers its line.
//
// MESITA-5766: a place sends at most app_limits'
// credit_requests_per_place_month requests in the window (Pato's number, in
// Admin). After every other guard and right before the row is written, the
// request takes one slot (limit_take, _shared/core/limits.ts); past the
// number it is request_limit with retry_at, nothing is stored, and the hit is
// logged in app_limit_hits. A replay is answered before it and takes no slot.
// A take that could not be asked throws (a 500): a request is never stored
// uncounted.
//
// MESITA-5895: a slot is spent only by a stored line. When the insert after
// the take stores nothing (the one-pending index refuses it, the same
// request_id won a race, or the write fails), the slot is given back
// (giveBackSlot, limitGiveBack) before the answer, so a refusal, a replay or
// an error never costs the place one of its requests. The refusal names the
// day a slot frees: the window is rolling, so "next month" was wrong.

import { type CreditLineErrorCode, type CreditLineRow, NOT_IN_CATALOG_SENTENCE } from "./credit-lines.ts";
import type { CreditLineRequest } from "./credit-lines-parse.ts";
import { creditQuestions, inCatalog, sizeClosedSentence, type SizeHistoryLine, sizeOpening } from "./credit-lines-catalog.ts";
import { moneyLabel } from "../core/money-label.ts";
import { type FxError, type FxRate, fxSupported, localCents, rate4 } from "./fx.ts";
import { checkQuestionnaire, sameAnswers, storedQuestionnaire, type StoredQuestionnaire } from "./credit-questionnaire.ts";
import type { LimitTake } from "../core/limits.ts";

export type RequestDeps = {
  /** The line this place already stored under request_id, if any. */
  byRequestId(requestId: string): Promise<CreditLineRow | null>;
  /** owner or Mesita staff (canManage) */
  isOwner: boolean;
  /** The onboarding state's stripe_ready: the place's Stripe account charges
   *  in the payments livemode. */
  stripeCharging: boolean;
  /** The onboarding state's credit_account_signed: a live agreement at the
   *  current terms version (an outdated signature reads false). */
  contractSigned: boolean;
  /** places.currency, upper case; the stored line holds it lower case (MESITA-6213) */
  currency: string;
  /** The place's request waiting for Mesita, or (MESITA-6751) its approved
   *  line waiting for the owner to accept it, in this livemode. */
  pending(): Promise<CreditLineRow | null>;
  /** MESITA-5686: the place's approved lines in this livemode, ended ones
   *  included: what opens the next size. */
  approvedLines(): Promise<readonly SizeHistoryLine[]>;
  rate(currency: string): Promise<FxRate | FxError>;
  /** MESITA-5766: takes one of the place's monthly request slots
   *  (limit_take('credit_requests_per_place_month', place id)). */
  takeSlot(): Promise<LimitTake>;
  /** MESITA-5895: gives the slot back when the insert stored nothing. Never
   *  throws: a slot that could not be given back errs toward fewer requests. */
  giveBackSlot(): Promise<void>;
  /** Inserts the pending line; "pending_exists" / "replay" when a unique index refuses it. */
  insert(row: NewLine): Promise<CreditLineRow | "pending_exists" | "replay">;
  terms: { version: string; sha256: string };
  fee: { min_bps: number; max_bps: number; fee_bps: number };
  signer: { id: string; email: string | null };
  livemode: boolean;
};

export type NewLine = {
  request_id: string;
  livemode: boolean;
  usd_cents: number;
  currency: string;
  fx_rate: string;
  fx_date: string;
  fx_source: "ecb" | "identity";
  local_cents: number;
  fee_min_bps: number;
  fee_max_bps: number;
  fee_bps: number;
  terms_version: string;
  text_sha256: string;
  status: "pending";
  signed_by: string;
  signed_by_email: string | null;
  /** The answers as asked and answered. */
  questionnaire: StoredQuestionnaire;
};

type RequestOutcome =
  | { ok: true; replay: boolean; line: CreditLineRow }
  | { ok: false; code: CreditLineErrorCode; error: string; extra?: Record<string, unknown> };

/** MESITA-5766, MESITA-5895: what request_limit says, with the day a slot
 *  frees (retry_at, UTC). The console says it in the owner's language from
 *  its own catalog (credit.requestLimit) and the same retry_at. */
export function requestLimitSentence(retryAt: string | null): string {
  const t = retryAt ? new Date(retryAt) : null;
  const day = t && !Number.isNaN(t.getTime())
    ? t.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    : null;
  return day
    ? `Your place has reached its limit of credit requests. You can ask again on ${day}.`
    : "Your place has reached its limit of credit requests. You can ask again in a few days.";
}

const fail = (code: CreditLineErrorCode, error: string, extra?: Record<string, unknown>): RequestOutcome =>
  ({ ok: false, code, error, ...(extra ? { extra } : {}) });

/** Whether a stored line is this same request sent again: the amount and
 *  the answers as sent, against what the line stored (none on both counts as
 *  the same). */
function samePayload(stored: CreditLineRow, req: CreditLineRequest): "same" | "amount" | "answers" {
  if (stored.usd_cents !== req.usd_cents) return "amount";
  return sameAnswers(storedQuestionnaire(stored.questionnaire), req.answers) ? "same" : "answers";
}

export async function requestCreditLine(deps: RequestDeps, req: CreditLineRequest): Promise<RequestOutcome> {
  const stored = await deps.byRequestId(req.request_id);
  if (stored) {
    const payload = samePayload(stored, req);
    if (payload === "same" && stored.livemode === deps.livemode) return { ok: true, replay: true, line: stored };
    return fail(
      "request_id_conflict",
      payload === "answers"
        ? "This request was already sent with other answers"
        : `This request was already sent for ${stored.usd_cents === null ? "another amount" : moneyLabel(stored.usd_cents, "USD")}`,
      { line_id: stored.id, usd_cents: stored.usd_cents },
    );
  }
  const lang = req.lang ?? "en";
  // MESITA-5956: stored in English for staff; the refusal in the owner's language.
  const checked = checkQuestionnaire(req.answers, creditQuestions(deps.currency), lang);
  if (!checked.ok) return fail("bad_questionnaire", checked.error, { field: checked.field, reason: checked.reason });
  if (!deps.isOwner) return fail("not_owner", "Only the owner can request a credit line");
  if (!deps.stripeCharging) return fail("stripe_not_charging", "Connect Stripe first");
  if (!deps.contractSigned) return fail("needs_contract", "Sign the Commerce agreement first");
  if (!inCatalog(req.usd_cents)) return fail("amount_not_in_catalog", NOT_IN_CATALOG_SENTENCE);
  const size = sizeOpening(await deps.approvedLines(), req.usd_cents);
  if (!size.open) {
    return fail("size_locked", sizeClosedSentence(req.usd_cents, size.needs_usd_cents), { needs_usd_cents: size.needs_usd_cents });
  }
  if (!fxSupported(deps.currency)) return fail("currency_unsupported", `Credit lines aren't available in ${deps.currency} yet`);
  const pending = await deps.pending();
  if (pending?.status === "approved") {
    return fail("accept_pending", "Mesita approved a credit line for your place. Accept it before asking for another", { line_id: pending.id });
  }
  if (pending) return fail("pending_exists", "A request is already waiting for Mesita", { line_id: pending.id });
  if (req.terms_version !== deps.terms.version) {
    return fail("terms_changed", "The credit line terms changed. Reload the page to read them and sign again", {
      terms_version: deps.terms.version,
    });
  }

  const fx = await deps.rate(deps.currency);
  if (!fx.ok) return fail(fx.code, fx.error, fx.retry_after_s ? { retry_after_s: fx.retry_after_s } : undefined);
  const local = localCents(req.usd_cents, fx.rate);
  if (req.fx_date !== null && req.fx_date !== fx.rate_date && fx.source !== "identity") {
    return fail("rate_changed", `The rate changed to ${rate4(fx.rate)}. Review and send again`, {
      fx_rate: rate4(fx.rate), fx_date: fx.rate_date, local_cents: local,
    });
  }

  // MESITA-5766: the last step before the write; nothing refused above it
  // spends a slot.
  const take = await deps.takeSlot();
  if (take.status === "failed") throw new Error(`credit request limit: ${take.error}`);
  if (take.status === "refused") {
    return fail("request_limit", requestLimitSentence(take.retryAt), { retry_at: take.retryAt });
  }

  const row: NewLine = {
    request_id: req.request_id,
    livemode: deps.livemode,
    usd_cents: req.usd_cents,
    currency: deps.currency.toLowerCase(),
    fx_rate: fx.rate,
    fx_date: fx.rate_date,
    fx_source: fx.source,
    local_cents: local,
    fee_min_bps: deps.fee.min_bps,
    fee_max_bps: deps.fee.max_bps,
    fee_bps: deps.fee.fee_bps,
    terms_version: deps.terms.version,
    text_sha256: deps.terms.sha256,
    status: "pending",
    signed_by: deps.signer.id,
    signed_by_email: deps.signer.email,
    questionnaire: checked.questionnaire,
  };
  // MESITA-5895: only a stored line keeps the slot just taken.
  let inserted: Awaited<ReturnType<RequestDeps["insert"]>>;
  try {
    inserted = await deps.insert(row);
  } catch (e) {
    await deps.giveBackSlot();
    throw e;
  }
  if (inserted === "pending_exists" || inserted === "replay") await deps.giveBackSlot();
  if (inserted === "pending_exists") {
    const now = await deps.pending();
    return fail("pending_exists", "A request is already waiting for Mesita", now ? { line_id: now.id } : undefined);
  }
  if (inserted === "replay") {
    const again = await deps.byRequestId(req.request_id);
    const payload = again ? samePayload(again, req) : "amount";
    if (again && payload === "same") return { ok: true, replay: true, line: again };
    return fail(
      "request_id_conflict",
      payload === "answers" ? "This request was already sent with other answers" : "This request was already sent for another amount",
      again ? { line_id: again.id } : undefined,
    );
  }
  return { ok: true, replay: false, line: inserted };
}
