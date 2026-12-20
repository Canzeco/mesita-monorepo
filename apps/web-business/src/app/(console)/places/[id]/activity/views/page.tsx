import { getPlaceViews, listPlaceViewsLog } from "@/lib/api/views";
import { pagePeriod } from "@/lib/monitor-period-server";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { customerParam, monitorPageHref } from "@/lib/monitor";
import { MonitorError } from "@/components/place-manage/MonitorList";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { ViewsLog, ViewsSummaryMissing } from "./ViewsLog";
import { ViewsAnalytics } from "./ViewsAnalytics";
import { ExportButton, MonitorToolbar } from "@/components/place-manage/ExportButton";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.viewsAndClicks"); } };

// Views (MESITA-3206; one list, MESITA-4538): who viewed,
// newest first; likes are their own page (MESITA-7262). ?customer=<key> shows one guest's views. Analytics on top
// (MESITA-4675, Pato: "do add analytics at the top"), computed from the raw
// events on every load; hidden while one guest is filtered. A summary that
// fails to load while the list loads says so in one quiet line (MESITA-5779).
export default async function ViewsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const customer = customerParam(sp.customer);
  // MESITA-6754: the totals, analytics and log follow the period; the chart keeps 30 days.
  const period = await pagePeriod(sp);
  const [views, log] = await Promise.all([getPlaceViews(id, period), listPlaceViewsLog(id, "views", undefined, customer, period)]);
  if (!log.ok) return <MonitorError code={log.code} error={log.error} retryHref={monitorPageHref(id, "views", { customer })} />;
  const timezone = views.ok ? views.data.timezone : "America/Mexico_City";
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <MonitorToolbar>
        <ExportButton placeId={id} kind="views" filter={{ customer, period }} name="views" timezone={timezone} />
      </MonitorToolbar>
      <PeriodPicker value={period} />
      {customer ? null : views.ok ? <ViewsAnalytics data={views.data} /> : <ViewsSummaryMissing />}
      <ViewsLog
        key={`${customer ?? ""}|${period}`}
        placeId={id}
        list="views"
        timezone={timezone}
        initial={log.data}
        customer={customer}
        period={period}
      />
    </div>
  );
}
