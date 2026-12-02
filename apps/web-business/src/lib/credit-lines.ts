// Credit lines (MESITA-5409): the twin of supabase/functions/_shared/
// credit-lines.ts as Business reads it. Display only: every amount, rate and
// state is the server's.

export type CreditLineState = "pending" | "live" | "rejected" | "withdrawn" | "ended";
export type CreditLineKind = "signed" | "legacy" | "manual";

export type CreditLineView = {
  id: string;
  /** 1 = the oldest live line; null when not live. */
  seq: number | null;
  state: CreditLineState;
  kind: CreditLineKind;
  usd_cents: number | null;
  currency: string;
  local_cents: number;
  /** 4 decimals; null for carried-over and granted lines. */
  fx_rate: string | null;
  fx_date: string | null;
  fx_source: "ecb" | "identity" | "legacy" | "manual";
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
  used_cents: number;
  remaining_cents: number;
};

export type CreditLineBlock =
  | "not_owner"
  | "stripe_not_charging"
  | "currency_unsupported"
  | "pending_exists"
  | "fx_unavailable"
  | "fx_stale";

export type CreditLineCatalog = {
  currency: string;
  supported: boolean;
  fx: { rate: string; rate_date: string; source: "ecb" | "identity" } | null;
  fx_error: { code: string; error: string; retry_after_s?: number } | null;
  options: { usd_cents: number; local_cents: number }[];
  fee: { min_bps: number; max_bps: number; fee_bps: number };
  terms: { version: string; text: string };
  can_request: boolean;
  blocked_by: CreditLineBlock | null;
  signer: { name: string | null; email: string | null };
};

const STATES: readonly CreditLineState[] = ["pending", "live", "rejected", "withdrawn", "ended"];

export function readCreditLines(v: unknown): CreditLineView[] | null {
  if (!Array.isArray(v)) return null;
  return v.filter((x): x is CreditLineView =>
    !!x && typeof x === "object" && typeof (x as CreditLineView).id === "string" &&
    STATES.includes((x as CreditLineView).state) && typeof (x as CreditLineView).local_cents === "number");
}

export function readCreditLineCatalog(v: unknown): CreditLineCatalog | null {
  if (!v || typeof v !== "object") return null;
  const o = v as CreditLineCatalog;
  if (typeof o.currency !== "string" || !Array.isArray(o.options) || !o.fee || !o.terms) return null;
  return o;
}

/** The headline: room left under the limit, or how far over it. */
export function headline(limitCents: number, outstandingCents: number): { over: boolean; cents: number } {
  return limitCents >= outstandingCents
    ? { over: false, cents: limitCents - outstandingCents }
    : { over: true, cents: outstandingCents - limitCents };
}

export const bpsPct = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;
