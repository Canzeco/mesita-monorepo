"use client";

// Payments › the fee breakdown (MESITA-6649, parent MESITA-6645, design
// Option A "Ledger"). Bills and vouchers carry no Mesita fee; a bid carries
// 10% of what the guest paid; the place pays Stripe's fee on every charge.
// Top to bottom: Day · Week · Month, the headline line ("MX$0 Mesita fee on
// N of M payments this week") with what the place got, the period table
// (Bills, Vouchers, Bids, then Total: Payments · Sales · Stripe fee · Mesita
// fee · You get), the three explainer lines, then Every payment, one row per
// payment (When · Payment · Guest paid · Stripe fee · Mesita fee · You get)
// with All · Bills · Vouchers · Bids. A free Mesita fee is the green
// "MX$0 · Free" box. Every number is the server's (lib/payments-ledger):
// Stripe's fee is the one Stripe reported, "—" until it has. The phone's twin
// is apps/mobile features/business/payments/ledger-box.tsx.

import { useState } from "react";
import { Card } from "@/components/shell/Page";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { dateLocale } from "@/i18n/date-locale";
import { useLanguage, useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { type Ledger, LEDGER_KINDS, LEDGER_PERIODS, type LedgerKind, type LedgerPeriod, type LedgerRow, ledgerRowsOf } from "@/lib/payments-ledger";

const VOUCHER_PRICE_KEYS = new Set(["voucher_200", "voucher_1000", "voucher_5000"]);
const TH = "px-4 py-3 text-xs font-semibold text-muted-foreground sm:px-5";
const TD = "px-4 py-3 sm:px-5";
const NUM = "text-right tabular-nums whitespace-nowrap";
const SEG = "rounded-lg px-4 py-2 text-sm";
const CHIP = "rounded-full border px-3 py-1.5 text-sm";

export function FeeLedger({ ledger, timezone }: { ledger: Ledger; timezone: string }) {
  const t = useT();
  const { language } = useLanguage();
  const [period, setPeriod] = useState<LedgerPeriod>("week");
  const [kind, setKind] = useState<LedgerKind | "all">("all");
  const cur = ledger.currency;
  const money = (c: number) => moneyLabel(c, cur);
  const minus = (c: number) => (c === 0 ? money(0) : `−${money(c)}`);
  const p = ledger.periods[period];
  const total = p.total;
  const rows = ledgerRowsOf(ledger, period, kind);
  const shown = rows.slice(0, 50);
  const locale = dateLocale(language, "en-US");
  const when = (iso: string) => {
    try {
      return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: timezone }).format(new Date(iso));
    } catch {
      return iso.slice(0, 16).replace("T", " ");
    }
  };
  const free = <StatusBox color="green" label={`${money(0)} · ${t("ledger.free")}`} />;
  const mesitaCell = (c: number, bid: boolean) => (c === 0 && !bid ? free : (
    <span>
      {minus(c)} {bid ? <span className="text-muted-foreground text-xs">10%</span> : null}
    </span>
  ));
  const stripeCell = (c: number | null) => (c === null ? "—" : minus(c));
  const rowName = (r: LedgerRow) =>
    r.kind === "bill" ? t("ledger.row_bill") : r.kind === "bid" ? t("ledger.row_bid") : VOUCHER_PRICE_KEYS.has(r.voucher ?? "") ? t("ledger.row_voucher", { amount: money(r.paid_cents) }) : t("ledger.row_voucher", { amount: "" }).trim();

  return (
    <Card className="flex flex-col overflow-hidden p-0 sm:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 sm:px-6">
        <div className="min-w-0">
          <h2 id="fee-ledger-title" className="text-base font-semibold">{t("ledger.title")}</h2>
          <p className="text-muted-foreground text-sm">{t("ledger.sub")}</p>
        </div>
        <div role="group" aria-label={t("ledger.periodLabel")} className="border-border bg-background flex rounded-xl border p-1">
          {LEDGER_PERIODS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={period === k}
              onClick={() => setPeriod(k)}
              className={cn(SEG, period === k ? "bg-foreground text-background font-semibold" : "text-muted-foreground hover:text-foreground")}
            >
              {t(`ledger.period_${k}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="border-border mt-4 flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4 sm:px-6">
        {total.count === 0 ? (
          <p className="text-muted-foreground text-sm">{t(`ledger.empty_${period}`)}</p>
        ) : (
          <>
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold sm:text-base">
              <StatusBox color="green" label={money(0)} />
              <span>{t(`ledger.headline_${period}`, { free: total.free_count, count: total.count })}</span>
            </p>
            <p className="text-muted-foreground text-sm tabular-nums">
              {t("ledger.youGot", { net: money(total.net_cents), sales: money(total.sales_cents) })}
              {total.sales_cents > 0 ? ` · ${((total.net_cents / total.sales_cents) * 100).toFixed(1)}%` : ""}
            </p>
          </>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-muted/40">
            <tr>
              <th scope="col" className={cn(TH, "text-left")}>{t("ledger.colType")}</th>
              <th scope="col" className={cn(TH, NUM)}>{t("ledger.colPayments")}</th>
              <th scope="col" className={cn(TH, NUM)}>{t("ledger.colSales")}</th>
              <th scope="col" className={cn(TH, NUM)}>{t("ledger.colStripeFee")}</th>
              <th scope="col" className={cn(TH, NUM)}>{t("ledger.colMesitaFee")}</th>
              <th scope="col" className={cn(TH, NUM)}>{t("ledger.colYouGet")}</th>
            </tr>
          </thead>
          <tbody className="divide-border divide-y">
            {LEDGER_KINDS.map((k) => {
              const s = p[k];
              return (
                <tr key={k}>
                  <th scope="row" className={cn(TD, "text-left font-semibold")}>{t(`ledger.kind_${k}`)}</th>
                  <td className={cn(TD, NUM)}>{s.count}</td>
                  <td className={cn(TD, NUM)}>{money(s.sales_cents)}</td>
                  <td className={cn(TD, NUM, "text-muted-foreground")}>{minus(s.stripe_fee_cents)}</td>
                  <td className={cn(TD, NUM)}>{mesitaCell(s.mesita_fee_cents, k === "bid")}</td>
                  <td className={cn(TD, NUM, "font-semibold")}>{money(s.net_cents)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-border bg-muted/40 border-t font-semibold">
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

      <div className="border-border text-muted-foreground grid gap-4 border-t px-5 py-4 text-xs leading-relaxed sm:grid-cols-3 sm:px-6">
        <p><b className="text-foreground">{t("ledger.explainFreeTitle")}</b> {t("ledger.explainFree")}</p>
        <p><b className="text-foreground">{t("ledger.explainBidTitle")}</b> {t("ledger.explainBid")}</p>
        <p><b className="text-foreground">{t("ledger.explainStripeTitle")}</b> {t("ledger.explainStripe")}</p>
      </div>

      <div className="border-border flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4 sm:px-6">
        <h3 className="text-base font-semibold">{t("ledger.every")}</h3>
        <div role="group" aria-label={t("ledger.colPayment")} className="flex flex-wrap gap-2">
          {(["all", ...LEDGER_KINDS] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn(CHIP, kind === k ? "border-foreground bg-foreground text-background" : "border-border bg-card text-muted-foreground hover:text-foreground")}
            >
              {k === "all" ? t("ledger.filterAll") : t(`ledger.kind_${k}`)}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="border-border text-muted-foreground border-t px-5 py-4 text-sm sm:px-6">{t(`ledger.empty_${period}`)}</p>
      ) : (
        <div className="border-border overflow-x-auto border-t">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-muted/40">
              <tr>
                <th scope="col" className={cn(TH, "text-left")}>{t("ledger.colWhen")}</th>
                <th scope="col" className={cn(TH, "text-left")}>{t("ledger.colPayment")}</th>
                <th scope="col" className={cn(TH, NUM)}>{t("ledger.colGuestPaid")}</th>
                <th scope="col" className={cn(TH, NUM)}>{t("ledger.colStripeFee")}</th>
                <th scope="col" className={cn(TH, NUM)}>{t("ledger.colMesitaFee")}</th>
                <th scope="col" className={cn(TH, NUM)}>{t("ledger.colYouGet")}</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className={cn(TD, "text-muted-foreground whitespace-nowrap")}>{when(r.at)}</td>
                  <td className={TD}>
                    {rowName(r)}
                    {r.refunded ? <span className="text-muted-foreground text-xs"> · {t("ledger.refunded")}</span> : null}
                  </td>
                  <td className={cn(TD, NUM)}>{money(r.paid_cents)}</td>
                  <td className={cn(TD, NUM, "text-muted-foreground")}>{stripeCell(r.stripe_fee_cents)}</td>
                  <td className={cn(TD, NUM)}>{mesitaCell(r.mesita_fee_cents, r.kind === "bid")}</td>
                  <td className={cn(TD, NUM, "font-semibold")}>{r.net_cents === null ? "—" : money(r.net_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="border-border bg-muted/40 text-muted-foreground space-y-1 border-t px-5 py-3 text-xs sm:px-6">
        {shown.length > 0 ? <p>{t("ledger.showing", { shown: shown.length, count: kind === "all" ? Math.max(total.count, shown.length) : p[kind].count })}</p> : null}
        {total.stripe_fee_missing > 0 ? <p>{t("ledger.feePending", { count: total.stripe_fee_missing })}</p> : null}
        <p>{t("ledger.stripeExact")}</p>
      </div>
    </Card>
  );
}
