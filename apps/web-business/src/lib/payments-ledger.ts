// Business › Payments' fee breakdown (MESITA-6649), as business-payments-get
// answers it in `ledger` (_shared/business/payments-ledger.ts). Every amount
// is the server's: the page adds nothing up and never works out a fee. A
// Stripe fee Stripe has not reported yet is null and reads "—".

export type LedgerKind = "bill" | "voucher" | "bid";
export type LedgerPeriod = "day" | "week" | "month";
export const LEDGER_PERIODS: readonly LedgerPeriod[] = ["day", "week", "month"];
export const LEDGER_KINDS: readonly LedgerKind[] = ["bill", "voucher", "bid"];

export type LedgerSum = {
  count: number;
  sales_cents: number;
  stripe_fee_cents: number;
  stripe_fee_missing: number;
  mesita_fee_cents: number;
  net_cents: number;
  free_count: number;
};

export type LedgerRow = {
  id: string;
  kind: LedgerKind;
  at: string;
  voucher: string | null;
  paid_cents: number;
  stripe_fee_cents: number | null;
  mesita_fee_cents: number;
  net_cents: number | null;
  refunded: boolean;
};

/** `vouchers`: the voucher sums by size (voucher_200 …), MESITA-6713; empty from an older server. */
export type LedgerPeriodView = { from: string; vouchers: Record<string, LedgerSum> } & Record<LedgerKind | "total", LedgerSum>;

export type Ledger = {
  currency: string;
  periods: Record<LedgerPeriod, LedgerPeriodView>;
  rows: LedgerRow[];
  rows_total: number;
};

const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
const nOrNull = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);

function readSum(raw: unknown): LedgerSum {
  const s = (raw ?? {}) as Record<string, unknown>;
  return {
    count: n(s.count),
    sales_cents: n(s.sales_cents),
    stripe_fee_cents: n(s.stripe_fee_cents),
    stripe_fee_missing: n(s.stripe_fee_missing),
    mesita_fee_cents: n(s.mesita_fee_cents),
    net_cents: n(s.net_cents),
    free_count: n(s.free_count),
  };
}

/** The server's `ledger`, or null when it sent none (a failed read, an older server). */
export function readLedger(raw: unknown, fallbackCurrency: string): Ledger | null {
  if (!raw || typeof raw !== "object") return null;
  const l = raw as Record<string, unknown>;
  const p = (l.periods ?? null) as Record<string, unknown> | null;
  if (!p) return null;
  const periods = {} as Ledger["periods"];
  for (const key of LEDGER_PERIODS) {
    const v = (p[key] ?? {}) as Record<string, unknown>;
    periods[key] = {
      from: typeof v.from === "string" ? v.from : new Date(0).toISOString(),
      bill: readSum(v.bill),
      voucher: readSum(v.voucher),
      bid: readSum(v.bid),
      total: readSum(v.total),
      vouchers: Object.fromEntries(
        Object.entries((v.vouchers ?? {}) as Record<string, unknown>).map(([k, x]) => [k, readSum(x)]),
      ),
    };
  }
  const rows: LedgerRow[] = [];
  for (const r of Array.isArray(l.rows) ? l.rows : []) {
    const o = (r ?? {}) as Record<string, unknown>;
    if (typeof o.id !== "string" || typeof o.at !== "string") continue;
    if (o.kind !== "bill" && o.kind !== "voucher" && o.kind !== "bid") continue;
    rows.push({
      id: o.id,
      kind: o.kind,
      at: o.at,
      voucher: typeof o.voucher === "string" ? o.voucher : null,
      paid_cents: n(o.paid_cents),
      stripe_fee_cents: nOrNull(o.stripe_fee_cents),
      mesita_fee_cents: n(o.mesita_fee_cents),
      net_cents: nOrNull(o.net_cents),
      refunded: o.refunded === true,
    });
  }
  return {
    currency: typeof l.currency === "string" && l.currency ? l.currency.toUpperCase() : fallbackCurrency,
    periods,
    rows,
    rows_total: n(l.rows_total),
  };
}

/** The rows paid in a period, of one kind or all: the list's filter. */
export function ledgerRowsOf(ledger: Ledger, period: LedgerPeriod, kind: LedgerKind | "all"): LedgerRow[] {
  const from = Date.parse(ledger.periods[period].from);
  return ledger.rows.filter((r) => Date.parse(r.at) >= from && (kind === "all" || r.kind === kind));
}
