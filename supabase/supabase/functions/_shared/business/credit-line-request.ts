// A place's balance limit request (MESITA-5409, MESITA-7407).
//
// The owner picks a size, the new total, and sends it with one click, which
// accepts the terms. Stripe may come before or after it. The rate and the
// local amount stored here are an estimate: both are fixed the day the limit
// goes live (credit-line-go-live.ts). local_cents is the increase alone.
//
// The order is fixed: the request_id replay first (a replay answers the stored
// row; another amount is request_id_conflict), then the owner, the Commerce
// account, the size, the currency, one request at a time, the terms version
// and the rate. Pure over its deps so every guard is tested without a database
// (credit-line-request.test.ts).
//
// MESITA-5849: a request names the terms version the owner was shown. Another
// version, or none, is terms_changed with the current one and stores nothing.
//
// MESITA-5766: a place sends at most app_limits'
// credit_requests_per_place_month requests in the window (Pato's number, in
// Admin). After every other guard and right before the row is written, the
// request takes one slot; past the number it is request_limit with retry_at,
// nothing is stored, and the hit is logged in app_limit_hits. A replay takes
// no slot. A take that could not be asked throws (a 500): a request is never
// stored uncounted.
//
// MESITA-5895: a slot is spent only by a stored row. When the insert after
// the take stores nothing, the slot is given back before the answer.
//
// MESITA-7712: a request is of one kind, standard unless it says special. The
// deps are already that kind's (its waiting request, its live rows, its
// terms), so the two pipelines never meet here. A request_id stored under the
// other kind is kind_mismatch, before anything else and with nothing written.

import { capacityKindOf, type CreditLineErrorCode, type CreditLineRow, KIND_MISMATCH, NOT_IN_CATALOG_SENTENCE } from "./credit-lines.ts";
import type { CreditLineRequest } from "./credit-lines-parse.ts";
import { inCatalog, type LimitLine, sizeClosedSentence, sizeOpening } from "./credit-lines-catalog.ts";
import { moneyLabel } from "../core/money-label.ts";
import { type FxError, type FxRate, fxSupported, localCents } from "./fx.ts";
import type { LimitTake } from "../core/limits.ts";

export type RequestDeps = {
  /** The line this place already stored under request_id, if any. */
  byRequestId(requestId: string): Promise<CreditLineRow | null>;
  /** owner or Mesita staff (canManage) */
  isOwner: boolean;
  /** The onboarding state's credit_account_signed: a live agreement at the
   *  current terms version (an outdated signature reads false). */
  contractSigned: boolean;
  /** places.currency, upper case; the stored line holds it lower case (MESITA-6213) */
  currency: string;
  /** The place's request waiting for Mesita, or its approved limit waiting
   *  for Stripe, in this livemode. */
  pending(): Promise<CreditLineRow | null>;
  /** The approved rows of the open account in this livemode: the limit the
   *  request starts from and the sizes open to it. */
  approvedLines(): Promise<readonly LimitLine[]>;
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
  /** Where the request came from: the record of the owner's acceptance. */
  from: { ip: string | null; user_agent: string | null };
  livemode: boolean;
};

export type NewLine = {
  request_id: string;
  livemode: boolean;
  usd_cents: number;
  raises_from_usd_cents: number;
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
  request_ip: string | null;
  request_user_agent: string | null;
  /** MESITA-7712: only on a special request. A standard row names no kind and
   *  takes the column's default, so what it writes is what it always wrote. */
  kind?: "special";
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
    ? `Your place has reached its number of capacity requests. You can ask again on ${day}.`
    : "Your place has reached its number of capacity requests. You can ask again in a few days.";
}

const fail = (code: CreditLineErrorCode, error: string, extra?: Record<string, unknown>): RequestOutcome =>
  ({ ok: false, code, error, ...(extra ? { extra } : {}) });

export async function requestCreditLine(deps: RequestDeps, req: CreditLineRequest): Promise<RequestOutcome> {
  const stored = await deps.byRequestId(req.request_id);
  if (stored) {
    if (capacityKindOf(stored) !== capacityKindOf(req)) {
      return fail("kind_mismatch", KIND_MISMATCH, { line_id: stored.id, kind: capacityKindOf(stored) });
    }
    if (stored.usd_cents === req.usd_cents && stored.livemode === deps.livemode) return { ok: true, replay: true, line: stored };
    return fail(
      "request_id_conflict",
      `This request was already sent for ${stored.usd_cents === null ? "another amount" : moneyLabel(stored.usd_cents, "USD")}`,
      { line_id: stored.id, usd_cents: stored.usd_cents },
    );
  }
  if (!deps.isOwner) return fail("not_owner", "Only the owner can request capacity");
  if (!deps.contractSigned) return fail("needs_contract", "Sign the Commerce agreement first");
  if (!inCatalog(req.usd_cents)) return fail("amount_not_in_catalog", NOT_IN_CATALOG_SENTENCE);
  const size = sizeOpening(await deps.approvedLines(), req.usd_cents);
  if (!size.open) {
    const why = sizeClosedSentence(req.usd_cents, size, req.kind);
    return size.code === "held"
      ? fail("limit_not_higher", why, { current_usd_cents: size.from_usd_cents })
      : fail("size_locked", why, { needs_usd_cents: size.needs_usd_cents });
  }
  if (!fxSupported(deps.currency)) return fail("currency_unsupported", `Capacity isn't available in ${deps.currency} yet`);
  const pending = await deps.pending();
  if (pending?.status === "approved") {
    return fail("approved_waiting", "Mesita approved your capacity. It goes live once Stripe takes payments; then you can ask for more", { line_id: pending.id });
  }
  if (pending) return fail("pending_exists", "A request is already waiting for Mesita", { line_id: pending.id });
  if (req.terms_version !== deps.terms.version) {
    return fail("terms_changed", "The capacity terms changed. Reload the page to read them and send again", {
      terms_version: deps.terms.version,
    });
  }

  const fx = await deps.rate(deps.currency);
  if (!fx.ok) return fail(fx.code, fx.error, fx.retry_after_s ? { retry_after_s: fx.retry_after_s } : undefined);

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
    raises_from_usd_cents: size.from_usd_cents,
    currency: deps.currency.toLowerCase(),
    fx_rate: fx.rate,
    fx_date: fx.rate_date,
    fx_source: fx.source,
    local_cents: localCents(req.usd_cents - size.from_usd_cents, fx.rate),
    fee_min_bps: deps.fee.min_bps,
    fee_max_bps: deps.fee.max_bps,
    fee_bps: deps.fee.fee_bps,
    terms_version: deps.terms.version,
    text_sha256: deps.terms.sha256,
    status: "pending",
    signed_by: deps.signer.id,
    signed_by_email: deps.signer.email,
    request_ip: deps.from.ip,
    request_user_agent: deps.from.user_agent,
    ...(req.kind === "special" ? { kind: req.kind } : {}),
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
    if (again && capacityKindOf(again) !== capacityKindOf(req)) {
      return fail("kind_mismatch", KIND_MISMATCH, { line_id: again.id, kind: capacityKindOf(again) });
    }
    if (again && again.usd_cents === req.usd_cents) return { ok: true, replay: true, line: again };
    return fail("request_id_conflict", "This request was already sent for another amount", again ? { line_id: again.id } : undefined);
  }
  return { ok: true, replay: false, line: inserted };
}
