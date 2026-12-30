import { getPlaceViews, listPlaceViewsLog } from "@/lib/api/views";
import { pagePeriod } from "@/lib/monitor-period-server";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { customerParam, monitorPageHref } from "@/lib/monitor";
import { MonitorError } from "@/components/place-manage/MonitorFrame";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { ViewsLog, ViewsSummaryMissing } from "./ViewsLog";
import { EngagementCharts, EngagementNumbers } from "./ViewsAnalytics";
import { getConsoleLanguage } from "@/i18n/server";
import { dateLocale } from "@/i18n/date-locale";
import { ExportButton, MonitorToolbar } from "@/components/place-manage/ExportButton";
import { placeTabHref } from "@/lib/routes";
import { word } from "@/i18n/word";
import { DEFAULT_PLACE_TZ } from "@mesita/place-profile/lib/place-time";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.views"); } };

// Views (Pato, 2026-12-19, MESITA-7474: "views & clicks & likes in the
// same page", under one word), in the Activity pattern (MESITA-7650, Pato:
// "keep design consistency across all the activity pages"): Export, the row
// of numbers Views · Opens · Likes, their three charts side by side, each
// with its own numbers (MESITA-7542), then one table. The table is Opens as
// the page opens and Likes at `?list=likes`, picked by the two words in its
// head; a view never says who, so Views has no table. Likes was its own page
// (MESITA-7262); its address redirects here. ?customer=<key> shows one
// guest's opens, the table alone. The numbers are computed from the raw
// events on every load (MESITA-4675); a summary that fails while the list
// loads says so in one quiet line (MESITA-5779).
export default async function ViewsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const customer = customerParam(sp.customer);
  // The table's list: the data calls an open a view.
  const list = !customer && sp.list === "likes" ? "likes" : "views";
  // MESITA-6754: the totals, analytics and log follow the period.
  const period = await pagePeriod(sp);
  const [views, log, { language }] = await Promise.all([getPlaceViews(id, period), listPlaceViewsLog(id, list, undefined, customer, period), getConsoleLanguage()]);
  if (!log.ok) return <MonitorError code={log.code} error={log.error} retryHref={monitorPageHref(id, "views", { customer })} />;
  const timezone = views.ok ? views.data.timezone : DEFAULT_PLACE_TZ;
  const base = placeTabHref(id, "views");
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <MonitorToolbar>
        <ExportButton placeId={id} kind={list} filter={{ customer, period }} name={list === "likes" ? "likes" : "opens"} timezone={timezone} />
      </MonitorToolbar>
      <PeriodPicker value={period} />
      {customer ? null : (
        <>
          {views.ok ? null : <ViewsSummaryMissing />}
          <EngagementNumbers data={views.ok ? views.data : null} />
          {views.ok ? <EngagementCharts data={views.data} locale={dateLocale(language, "en-GB")} /> : null}
        </>
      )}
      <ViewsLog
        key={`${list}|${customer ?? ""}|${period}`}
        placeId={id}
        list={list}
        hrefs={{ views: base, likes: `${base}?list=likes` }}
        timezone={timezone}
        initial={log.data}
        total={list === "likes" && views.ok ? views.data.likes : undefined}
        counted={views.ok ? (list === "likes" ? views.data.likes : (views.data.analytics?.views ?? views.data.views)) : 0}
        customer={customer}
        period={period}
      />
    </div>
  );
}
