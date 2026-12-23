// The balance limit: its sizes, the fee and the terms (MESITA-5409; split out
// of credit-lines.ts, MESITA-7051). What the request box previews and which
// sizes are open (MESITA-7407).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { MESITA_FEE_BPS_VOUCHER } from "../wallet/money.ts";
import { type FxError, type FxRate, fxStore, fxSupported, localCents, usdRate } from "./fx.ts";
import { moneyLabel } from "../core/money-label.ts";
import { type CapacityKind, CREDIT_LINE_CATALOG_USD_CENTS, CREDIT_TERMS_VERSION, type CreditLineRow } from "./credit-lines.ts";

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

/** One size as the request box previews it: the new total in US dollars and in
 *  the place's money. */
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

/** Why a size is closed, the code the console reads its sentence by:
 *  `held` (not above the limit the place has), `needs_smaller` (US$100,000
 *  before US$10,000; `needs_usd_cents` names it) or `lines_unread` (the
 *  place's limit could not be read). */
type ClosedCode = "held" | "needs_smaller" | "lines_unread";

type CatalogOptionView = CatalogOption & {
  open: boolean;
  needs_usd_cents: number | null;
  closed_code: ClosedCode | null;
};

/** Marks each size by the place's rows of this livemode. A size's local amount
 *  is what the limit would be: what is live today, at the rates it got, plus
 *  the increase at today's rate. `lines` null (the read failed): every size is
 *  closed; the door still decides by its own read. */
export function markCatalogOptions(
  options: readonly CatalogOption[],
  lines: readonly LimitLine[] | null,
  rate: string | null,
): CatalogOptionView[] {
  return options.map((o) => {
    if (lines === null) return { ...o, open: false, needs_usd_cents: null, closed_code: "lines_unread" };
    const s = sizeOpening(lines, o.usd_cents);
    if (!s.open) return { ...o, open: false, needs_usd_cents: s.needs_usd_cents ?? null, closed_code: s.code };
    const live = liveLimit(lines);
    const local_cents = rate === null ? o.local_cents : live.local_cents + localCents(o.usd_cents - live.usd_cents, rate);
    return { ...o, local_cents, open: true, needs_usd_cents: null, closed_code: null };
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

export function inCatalog(usdCents: number): boolean {
  return (CREDIT_LINE_CATALOG_USD_CENTS as readonly number[]).includes(usdCents);
}

// ── Which sizes are open (MESITA-7407) ─────────────────────────────────────
// The limit only grows while the Commerce account is open, so a size is open
// when it is above the one live today. US$1,000 and US$10,000 are open to a
// first request; US$100,000 only to a place already at US$10,000. A limit
// staff granted or carried over names no US$ size and opens nothing. The
// caller passes the rows of the open account in one livemode. This is the one
// rule: the request door refuses by it and business-payments-get marks the
// sizes by it, so the dialog never computes it.

/** The fields of a row the rule reads. */
export type LimitLine = Pick<CreditLineRow, "usd_cents" | "local_cents" | "status" | "fx_source" | "accepted_at" | "ended_at">;

/** The limit live today: its US$ size (0 with none, or with only granted rows)
 *  and the sum of its rows in the place's money. */
export function liveLimit(lines: readonly LimitLine[]): { usd_cents: number; local_cents: number } {
  const live = lines.filter((l) => l.status === "approved" && !!l.accepted_at && !l.ended_at);
  return {
    usd_cents: Math.max(0, ...live.filter((l) => l.fx_source === "ecb" || l.fx_source === "identity").map((l) => Number(l.usd_cents ?? 0))),
    local_cents: live.reduce((sum, l) => sum + Number(l.local_cents), 0),
  };
}

type SizeOpening =
  | { open: true; from_usd_cents: number }
  | { open: false; code: "held"; from_usd_cents: number; needs_usd_cents?: undefined }
  | { open: false; code: "needs_smaller"; from_usd_cents: number; needs_usd_cents: number };

const TOP_SIZE = CREDIT_LINE_CATALOG_USD_CENTS[2];
const TOP_SIZE_NEEDS = CREDIT_LINE_CATALOG_USD_CENTS[1];

/** Whether `usdCents` (a catalog size) is open to a place with these rows. */
export function sizeOpening(lines: readonly LimitLine[], usdCents: number): SizeOpening {
  const from = liveLimit(lines).usd_cents;
  if (usdCents <= from) return { open: false, code: "held", from_usd_cents: from };
  if (usdCents === TOP_SIZE && from < TOP_SIZE_NEEDS) {
    return { open: false, code: "needs_smaller", from_usd_cents: from, needs_usd_cents: TOP_SIZE_NEEDS };
  }
  return { open: true, from_usd_cents: from };
}

/** A closed size's sentence in English, the refusal's `error`. The console
 *  says its own from the code (MESITA-5956). */
export function sizeClosedSentence(usdCents: number, s: Extract<SizeOpening, { open: false }>, kind?: CapacityKind): string {
  const name = kind === "special" ? "Future Sales capacity" : "Prepaid capacity";
  return s.code === "held"
    ? `Your ${name} is already ${moneyLabel(s.from_usd_cents, "USD")}. Ask for a higher one`
    : `${moneyLabel(usdCents, "USD")} opens once your ${name} is ${moneyLabel(s.needs_usd_cents, "USD")}`;
}
