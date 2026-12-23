import { pagePeriod } from "@/lib/monitor-period-server";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { listMonitor } from "@/lib/api/monitor";
import { placeTabHref } from "@/lib/routes";
import { customerParam, monitorPageHref, uuidParam } from "@/lib/monitor";
import { ExportButton, MonitorToolbar } from "@/components/place-manage/ExportButton";
import { MonitorAnalytics } from "@/components/place-manage/MonitorAnalytics";
import { MonitorCard, MonitorError } from "@/components/place-manage/MonitorFrame";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { VisitRows } from "@/components/place-manage/VisitRows";
import { LiveRefresh } from "@/lib/realtime/live-page";
import { word } from "@/i18n/word";
import { requireTab } from "@/lib/identity";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.bills"); } };

// Bills (Visits until MESITA-7750; MESITA-4538): every bill, one list, each linked to the payments that
// paid it. Rows, not a table (MESITA-4732); a
// row opens its modal (MESITA-5379). A failed read is the Monitor frame's
// error card, an empty list its empty state. No off state: Mesita Credits are
// always accepted.
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  // MESITA-7700: with the capability off this address is a 404, like any unknown one.
  await requireTab("bills");
  const sp = await searchParams;
  // MESITA-6728: the period rides with the filter, so later pages and the export follow it.
  const period = await pagePeriod(sp);
  const filter = { id: uuidParam(sp.id), customer: customerParam(sp.customer), period };
  const r = await listMonitor(id, "visits", filter);
  if (!r.ok) return <MonitorError code={r.code} error={r.error} retryHref={monitorPageHref(id, "bills", filter)} />;
  // Analytics on top (MESITA-4677): first, unfiltered page only.
  const analytics = r.data.analytics ? ({ kind: "visits" as const, ...r.data.analytics } as Parameters<typeof MonitorAnalytics>[0]["analytics"]) : null;
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {/* MESITA-5806: a place event re-reads this page; the list keeps its place. */}
      <LiveRefresh />
      <MonitorToolbar>
        <ExportButton placeId={id} kind="visits" filter={filter} name="bills" />
      </MonitorToolbar>
      {/* MESITA-6728: the period over the numbers and the list. */}
      <PeriodPicker value={period} />
      {analytics ? <MonitorAnalytics analytics={analytics} currency={r.data.currency} /> : null}
      <MonitorCard>
        <VisitRows
          key={`${filter.id ?? ""}|${filter.customer ?? ""}|${period}`}
          placeId={id}
          initial={r.data}
          filter={filter}
          clearHref={placeTabHref(id, "bills")}
        />
      </MonitorCard>
    </div>
  );
}
