import { z } from "zod";

// PAYMENTS' FEE BREAKDOWN (MESITA-6649; web-business lib/payments-ledger.ts):
// business-payments-get's `ledger`, read as the web reads it. Every amount
// is the server's: the phone adds nothing up and never works out a fee. A
// Stripe fee Stripe has not reported yet is null and reads "—".

export type LedgerKind = "bill" | "voucher" | "bid";
export type LedgerPeriod = "day" | "week" | "month";
export const LEDGER_PERIODS: readonly LedgerPeriod[] = ["day", "week", "month"];
export const LEDGER_KINDS: readonly LedgerKind[] = ["bill", "voucher", "bid"];

const n = z.number().catch(0);
const sum = z
  .object({ count: n, sales_cents: n, stripe_fee_cents: n, stripe_fee_missing: n, mesita_fee_cents: n, net_cents: n, free_count: n })
  .catch({ count: 0, sales_cents: 0, stripe_fee_cents: 0, stripe_fee_missing: 0, mesita_fee_cents: 0, net_cents: 0, free_count: 0 });
export type LedgerSum = z.infer<typeof sum>;

const period = z.object({ from: z.string().catch(new Date(0).toISOString()), bill: sum, voucher: sum, bid: sum, total: sum });
export type LedgerPeriodView = z.infer<typeof period>;

const row = z.object({
  id: z.string(),
  kind: z.enum(["bill", "voucher", "bid"]),
  at: z.string(),
  voucher: z.string().nullish().catch(null),
  paid_cents: n,
  stripe_fee_cents: z.number().nullable().catch(null),
  mesita_fee_cents: n,
  net_cents: z.number().nullable().catch(null),
  refunded: z.boolean().catch(false),
});
export type LedgerRow = z.infer<typeof row>;

const ledger = z.object({
  currency: z.string().catch("MXN"),
  periods: z.object({ day: period, week: period, month: period }),
  rows: z.array(z.unknown()).catch([]),
  rows_total: n,
});

export type Ledger = {
  currency: string;
  periods: Record<LedgerPeriod, LedgerPeriodView>;
  rows: LedgerRow[];
  rowsTotal: number;
};

/** The server's `ledger`, or null when it sent none (a failed read, an older server). */
export function readLedger(raw: unknown): Ledger | null {
  const l = ledger.safeParse(raw);
  if (!l.success) return null;
  const rows: LedgerRow[] = [];
  for (const r of l.data.rows) {
    const p = row.safeParse(r);
    if (p.success) rows.push({ ...p.data, voucher: p.data.voucher ?? null });
  }
  return { currency: l.data.currency.toUpperCase(), periods: l.data.periods, rows, rowsTotal: l.data.rows_total };
}

/** The rows paid in a period, of one kind or all: the list's filter. */
export function ledgerRowsOf(l: Ledger, p: LedgerPeriod, kind: LedgerKind | "all"): LedgerRow[] {
  const from = Date.parse(l.periods[p].from);
  return l.rows.filter((r) => Date.parse(r.at) >= from && (kind === "all" || r.kind === kind));
}
