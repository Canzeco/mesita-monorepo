"use client";

// Payouts › From Mesita (MESITA-7762): what Mesita paid the place ahead for a
// forward sale. Its own card under Stripe's payouts: it went by bank, outside
// Stripe, so it is in none of Stripe's numbers, pages or counts. Drawn only
// when the server sent it (the Special gate is on) and there is one to show.

import { BankIcon } from "@phosphor-icons/react/dist/ssr";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { useT } from "@/i18n/useT";
import { word } from "@/i18n/word";
import { day, money, type FromMesitaRow } from "@/lib/monitor";
import type { Column } from "@/lib/monitor-columns";
import { MonitorCard, TableHead } from "./MonitorFrame";
import { MonitorTable } from "./MonitorTable";

const TONE: Record<string, StatusColor> = { selling: "green", sold_out: "blue", paused: "amber", closed: "grey" };
const STATUS: Record<string, () => string> = {
  selling: () => word("payouts.label.fromMesitaOpen"),
  sold_out: () => word("payouts.label.fromMesitaSoldOut"),
  paused: () => word("payouts.label.fromMesitaPaused"),
  closed: () => word("payouts.label.fromMesitaClosed"),
};

const COLUMNS: Column<FromMesitaRow>[] = [
  { get label() { return word("payouts.label.recorded"); }, phone: "sub", text: (r, tz, lng) => day(r.recorded_at, tz, lng) },
  { get label() { return word("payouts.label.creditSold"); }, text: (r) => `${money(r.sold_cents, r.currency)} / ${money(r.face_cents, r.currency)}` },
  { get label() { return word("common.label.amount"); }, numeric: true, phone: "main", text: (r) => money(r.paid_cents, r.currency) },
  { get label() { return word("common.label.status"); }, text: (r) => STATUS[r.status]?.() ?? r.status, tone: (r) => TONE[r.status] ?? "grey" },
];

export function FromMesita({ rows, timezone }: { rows: FromMesitaRow[] | null | undefined; timezone: string }) {
  const t = useT();
  if (rows === undefined || rows?.length === 0) return null;
  return (
    <MonitorCard>
      <section className="flex min-w-0 flex-col" aria-label={t("payouts.label.fromMesita")}>
        <TableHead title={t("payouts.label.fromMesita")} total={rows?.length ?? null} />
        <p role={rows ? undefined : "alert"} className="text-muted-foreground px-4 pb-4 text-ds-subhead sm:px-6">
          {t(rows ? "payouts.fromMesitaSub" : "payouts.fromMesitaFailed")}
        </p>
        {rows ? (
          <MonitorTable
            rows={rows}
            rowKey={(r) => r.id}
            guestLabel={t("payouts.label.paidFor")}
            guest={(_r, sub) => (
              <span className="flex items-start gap-3 lg:items-center">
                <span className="bg-muted text-muted-foreground grid size-7 shrink-0 place-items-center rounded-full">
                  <BankIcon size={14} aria-hidden />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium">{t("payouts.label.forwardSale")}</span>
                  {sub ? <span className="text-muted-foreground text-ds-caption-1">{sub}</span> : null}
                </span>
              </span>
            )}
            columns={COLUMNS}
            timezone={timezone}
          />
        ) : null}
      </section>
    </MonitorCard>
  );
}
