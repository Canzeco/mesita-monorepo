import { getPlaceViews, listPlaceViewsLog } from "@/lib/api/views";
import { pagePeriod } from "@/lib/monitor-period-server";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { monitorPageHref } from "@/lib/monitor";
import { MonitorError } from "@/components/place-manage/MonitorList";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { ExportButton, MonitorToolbar } from "@/components/place-manage/ExportButton";
import { ViewsAnalytics } from "../views/ViewsAnalytics";
import { ViewsLog, ViewsSummaryMissing } from "../views/ViewsLog";

export const dynamic = "force-dynamic";
export const metadata = { title: "Likes" };

// Likes (MESITA-7262, Pato: "divide views and likes"): who liked the place,
// newest first. Views' page over the same log, likes only.
export default async function LikesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const period = await pagePeriod(await searchParams);
  const [views, log] = await Promise.all([getPlaceViews(id, period), listPlaceViewsLog(id, "likes", undefined, null, period)]);
  if (!log.ok) return <MonitorError code={log.code} error={log.error} retryHref={monitorPageHref(id, "likes")} />;
  const timezone = views.ok ? views.data.timezone : "America/Mexico_City";
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <MonitorToolbar>
        <ExportButton placeId={id} kind="likes" filter={{ period }} name="likes" timezone={timezone} />
      </MonitorToolbar>
      <PeriodPicker value={period} />
      {views.ok ? <ViewsAnalytics data={views.data} list="likes" /> : <ViewsSummaryMissing />}
      <ViewsLog key={period} placeId={id} list="likes" timezone={timezone} initial={log.data} period={period} />
    </div>
  );
}
