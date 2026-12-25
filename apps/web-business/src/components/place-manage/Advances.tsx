"use client";

// Activity › Funding (MESITA-7762): each Mesita Capital purchase Mesita paid the place
// for, and how much of its credit is sold. The money went to the place's bank,
// outside Stripe, and the line under the title says so.

import { HandCoinsIcon } from "@phosphor-icons/react/dist/ssr";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { useT } from "@/i18n/useT";
import { word } from "@/i18n/word";
import { day, money, type PlaceAdvance } from "@/lib/monitor";
import type { Column } from "@/lib/monitor-columns";
import { MonitorCard, MonitorEmpty, TableHead } from "./MonitorFrame";
import { MonitorTable } from "./MonitorTable";

const TONE: Record<string, StatusColor> = { selling: "green", sold_out: "blue", paused: "amber", closed: "grey" };
const STATUS: Record<string, () => string> = {
  selling: () => word("advances.label.open"),
  sold_out: () => word("advances.label.soldOut"),
  paused: () => word("advances.label.paused"),
  closed: () => word("advances.label.closed"),
};

const COLUMNS: Column<PlaceAdvance>[] = [
  { get label() { return word("advances.label.recorded"); }, phone: "sub", text: (r, tz, lng) => day(r.recorded_at, tz, lng) },
  { get label() { return word("advances.label.creditSold"); }, text: (r) => (r.sold_cents === null || r.face_cents === null ? "—" : `${money(r.sold_cents, r.currency)} / ${money(r.face_cents, r.currency)}`) },
  { get label() { return word("advances.label.paid"); }, numeric: true, phone: "main", text: (r) => (r.paid_cents === null ? word("advances.label.formerOwner") : money(r.paid_cents, r.currency)) },
  { get label() { return word("common.label.status"); }, text: (r) => STATUS[r.status]?.() ?? r.status, tone: (r) => TONE[r.status] ?? "grey" },
];

export function Advances({ rows, timezone }: { rows: PlaceAdvance[]; timezone: string }) {
  const t = useT();
  if (!rows.length) return <MonitorEmpty text={t("advances.none")} />;
  return (
    <MonitorCard>
      <section className="flex min-w-0 flex-col" aria-label={t("advances.label.advances")}>
        <TableHead title={t("advances.label.advances")} total={rows.length} />
        <p className="text-muted-foreground px-4 pb-4 text-ds-subhead sm:px-6">{t("advances.bank")}</p>
        <MonitorTable
          rows={rows}
          rowKey={(r) => r.id}
          guestLabel={t("advances.label.paidFor")}
          guest={(_r, sub) => (
            <span className="flex items-start gap-3 lg:items-center">
              <span className="bg-muted text-muted-foreground grid size-7 shrink-0 place-items-center rounded-full">
                <HandCoinsIcon size={14} aria-hidden />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="font-medium">{t("advances.label.forwardSale")}</span>
                {sub ? <span className="text-muted-foreground text-ds-caption-1">{t("advances.recordedOn", { date: sub })}</span> : null}
              </span>
            </span>
          )}
          columns={COLUMNS}
          timezone={timezone}
        />
      </section>
    </MonitorCard>
  );
}
