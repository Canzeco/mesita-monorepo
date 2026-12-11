"use client";

// Payments › Analytics (MESITA-6713, board V5; it replaced the Fee breakdown
// of MESITA-6649): Day · Week · Month and one table, Payment · Payments ·
// Guests paid · Stripe fee · Mesita fee · You get, rows Bill, Voucher - Small,
// Voucher - Big, Bid, then Total. Numbers only (Pato: "just leave the
// numbers"): no share bars, no list of single payments. Every amount is the
// server's ledger (lib/payments-ledger); the voucher rows are its sums by
// size. Stripe's fee is the one Stripe reported; a payment it has not
// reported yet is counted in a note under the table.

import { useState } from "react";
import { Card } from "@/components/shell/Page";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { type Ledger, LEDGER_PERIODS, type LedgerPeriod, type LedgerSum } from "@/lib/payments-ledger";
import { PAYMENT_NAMES } from "./SwitchesTable";

const TH = "text-muted-foreground px-4 py-3 text-xs font-semibold first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6";
const TD = "px-4 py-3.5 first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6";
const NUM = "text-right tabular-nums whitespace-nowrap";
const SEG = "rounded-lg px-3.5 py-1.5 text-sm";

const EMPTY: LedgerSum = { count: 0, sales_cents: 0, stripe_fee_cents: 0, stripe_fee_missing: 0, mesita_fee_cents: 0, net_cents: 0, free_count: 0 };

/** The voucher sizes, in order; Medium only when one was sold (it is off sale, MESITA-6667). */
const VOUCHER_ROWS = [
  { key: "voucher_200", name: PAYMENT_NAMES.small, always: true },
  { key: "voucher_1000", name: PAYMENT_NAMES.medium, always: false },
  { key: "voucher_5000", name: PAYMENT_NAMES.big, always: true },
] as const;

export function Analytics({ ledger, bids }: { ledger: Ledger; /** The `bids` flag: the Bid row shows with it, or once a bid was paid. */ bids: boolean }) {
  const t = useT();
  const [period, setPeriod] = useState<LedgerPeriod>("week");
  const cur = ledger.currency;
  const money = (c: number) => moneyLabel(c, cur);
  const minus = (c: number) => (c === 0 ? money(0) : `−${money(c)}`);
  const p = ledger.periods[period];
  // An older server sends no split: one Vouchers row then, never a wrong one.
  const split = Object.keys(p.vouchers).length > 0 || p.voucher.count === 0;
  const rows: { key: string; name: string; sum: LedgerSum }[] = [
    { key: "bill", name: PAYMENT_NAMES.bill, sum: p.bill },
    ...(split
      ? VOUCHER_ROWS.filter((v) => v.always || (p.vouchers[v.key]?.count ?? 0) > 0).map((v) => ({ key: v.key, name: v.name, sum: p.vouchers[v.key] ?? EMPTY }))
      : [{ key: "voucher", name: t("ledger.kind_voucher"), sum: p.voucher }]),
    ...(bids || p.bid.count > 0 ? [{ key: "bid", name: PAYMENT_NAMES.bid, sum: p.bid }] : []),
  ];
  const total = p.total;

  return (
    <Card className="flex flex-col overflow-hidden p-0 sm:p-0">
      <section aria-labelledby="payments-analytics" className="flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 sm:px-6">
          <h2 id="payments-analytics" className="font-sans text-lg font-semibold">
            {t("offers.analyticsTitle")}
          </h2>
          <div role="group" aria-label={t("ledger.periodLabel")} className="bg-muted flex rounded-xl p-1">
            {LEDGER_PERIODS.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={period === k}
                onClick={() => setPeriod(k)}
                className={cn(SEG, period === k ? "bg-card font-semibold shadow-xs" : "text-muted-foreground hover:text-foreground")}
              >
                {t(`ledger.period_${k}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm" data-payments-analytics>
            <thead className="bg-muted/40">
              <tr>
                <th scope="col" className={cn(TH, "w-[30%] text-left")}>{t("offers.colPayment")}</th>
                <th scope="col" className={cn(TH, NUM)}>{t("ledger.colPayments")}</th>
                <th scope="col" className={cn(TH, NUM)}>{t("ledger.colGuestPaid")}</th>
                <th scope="col" className={cn(TH, NUM)}>{t("ledger.colStripeFee")}</th>
                <th scope="col" className={cn(TH, NUM)}>{t("ledger.colMesitaFee")}</th>
                <th scope="col" className={cn(TH, NUM)}>{t("ledger.colYouGet")}</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {rows.map((r) => (
                <tr key={r.key}>
                  <th scope="row" className={cn(TD, "text-left font-semibold")}>{r.name}</th>
                  <td className={cn(TD, NUM)}>{r.sum.count}</td>
                  <td className={cn(TD, NUM)}>{money(r.sum.sales_cents)}</td>
                  <td className={cn(TD, NUM)}>{minus(r.sum.stripe_fee_cents)}</td>
                  <td className={cn(TD, NUM)}>{minus(r.sum.mesita_fee_cents)}</td>
                  <td className={cn(TD, NUM, "font-semibold")}>{money(r.sum.net_cents)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-muted/40 border-border border-t font-bold">
              <tr>
                <th scope="row" className={cn(TD, "text-left")}>{t("ledger.total")}</th>
                <td className={cn(TD, NUM)}>{total.count}</td>
                <td className={cn(TD, NUM)}>{money(total.sales_cents)}</td>
                <td className={cn(TD, NUM)}>{minus(total.stripe_fee_cents)}</td>
                <td className={cn(TD, NUM)}>{minus(total.mesita_fee_cents)}</td>
                <td className={cn(TD, NUM)}>{money(total.net_cents)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {total.stripe_fee_missing > 0 ? (
          <p className="border-border text-muted-foreground border-t px-5 py-3 text-xs sm:px-6">{t("ledger.feePending", { count: total.stripe_fee_missing })}</p>
        ) : null}
      </section>
    </Card>
  );
}
