// Credit lines: the catalog, the fee and the terms (MESITA-5409; split out
// of credit-lines.ts, MESITA-7051). What the request box previews, the
// questionnaire in the place's money, the order of sizes and Admin's fee inputs.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { MESITA_FEE_BPS_VOUCHER } from "../wallet/money.ts";
import { type FxError, type FxRate, fxStore, fxSupported, localCents, usdRate } from "./fx.ts";
import { creditQuestionnaire, type Question, type QuestionnaireLanguage } from "./credit-questionnaire.ts";
import { moneyLabel } from "../core/money-label.ts";
import { CREDIT_LINE_CATALOG_USD_CENTS, CREDIT_TERMS_VERSION, type CreditLineRow } from "./credit-lines.ts";

export type FeeTerms = { min_bps: number; max_bps: number; fee_bps: number };

/** Mesita's fee as a new line records it: 5 %, a range of 5 % to 5 %
 *  (MESITA_FEE_BPS_VOUCHER; the fee is locked, docs/pricing/mesitas-fee.md).
 *  Kept async so its callers do not move. */
export function readFeeTerms(_admin?: SupabaseClient): Promise<FeeTerms> {
  return Promise.resolve({ min_bps: MESITA_FEE_BPS_VOUCHER, max_bps: MESITA_FEE_BPS_VOUCHER, fee_bps: MESITA_FEE_BPS_VOUCHER });
}

type CreditTerms = { version: string; text: string; sha256: string };

export async function readCreditTerms(admin: SupabaseClient, version = CREDIT_TERMS_VERSION): Promise<CreditTerms> {
  const { data, error } = await admin.from("credit_terms").select("version, text, sha256").eq("version", version).maybeSingle();
  if (error) throw new Error(`credit_terms: ${error.message}`);
  if (!data) throw new Error(`credit_terms: no version ${version}`);
  return data as CreditTerms;
}

/** One catalog option as the request box previews it. */
type CatalogOption = { usd_cents: number; local_cents: number };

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

function catalogOptions(rate: string): CatalogOption[] {
  return CREDIT_LINE_CATALOG_USD_CENTS.map((usd) => ({ usd_cents: usd, local_cents: localCents(usd, rate) }));
}

/** Why a catalog size is closed (MESITA-5956), the code the console reads
 *  its sentence by, in the owner's language: `needs_smaller` (the size below
 *  must be approved first, `needs_usd_cents` names it) or `lines_unread`
 *  (the place's lines could not be read). */
type ClosedCode = "needs_smaller" | "lines_unread";

/** A catalog option as business-payments-get answers it (MESITA-5686):
 *  open or closed by sizeOpening, with why a closed one is closed as a code
 *  (`closed_code`) and as the server's English sentence (`closed_reason`,
 *  for an older console and whoever reads the wire). */
type CatalogOptionView = CatalogOption & {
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

type SizeOpening = { open: true } | { open: false; needs_usd_cents: number };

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
