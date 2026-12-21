import { getPlaceViews, listPlaceViewsLog } from "@/lib/api/views";
import { pagePeriod } from "@/lib/monitor-period-server";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { customerParam, monitorPageHref } from "@/lib/monitor";
import { MonitorError } from "@/components/place-manage/MonitorList";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { ViewsLog, ViewsSummaryMissing } from "./ViewsLog";
import { EngagementCard, type EngagementTab } from "./ViewsAnalytics";
import { getConsoleLanguage } from "@/i18n/server";
import { dateLocale } from "@/i18n/date-locale";
import { ExportButton, MonitorToolbar } from "@/components/place-manage/ExportButton";
import { placeTabHref } from "@/lib/routes";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.engagement"); } };

// Engagement (Pato, 2026-12-19, MESITA-7474: "views & clicks & likes in the
// same page", under one word): one card (EngagementCard, MESITA-7634) whose
// rows Views · Clicks · Likes are both the numbers and the picker
// (MESITA-7542, Pato: "you must have analytics for views and clicks and
// likes, not only views"); the open one's chart by day and its own numbers
// sit in the same card. Clicks
// (`?list=clicks`) and Likes (`?list=likes`) end with their table; Views, the
// page as it opens, has none, since a view never says who. Likes was its own
// page (MESITA-7262); its address redirects here. ?customer=<key> shows one
// guest's clicks, with no card. The numbers are computed from the raw events on every
// load (MESITA-4675); a summary that fails while the list loads says so in one
// quiet line (MESITA-5779).
export default async function ViewsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const customer = customerParam(sp.customer);
  const tab: EngagementTab = customer || sp.list === "clicks" ? "clicks" : sp.list === "likes" ? "likes" : "views";
  // The table's list: the data calls a click a view.
  const list = tab === "likes" ? "likes" : "views";
  // MESITA-6754: the totals, analytics and log follow the period.
  const period = await pagePeriod(sp);
  const [views, log, { language }] = await Promise.all([
    getPlaceViews(id, period),
    tab === "views" ? null : listPlaceViewsLog(id, list, undefined, customer, period),
    getConsoleLanguage(),
  ]);
  if (log && !log.ok) return <MonitorError code={log.code} error={log.error} retryHref={monitorPageHref(id, "views", { customer })} />;
  const timezone = views.ok ? views.data.timezone : "America/Mexico_City";
  const base = placeTabHref(id, "views");
  const hrefs = { views: base, clicks: `${base}?list=clicks`, likes: `${base}?list=likes` };
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {tab === "views" ? null : (
        <MonitorToolbar>
          <ExportButton placeId={id} kind={list} filter={{ customer, period }} name={list === "likes" ? "likes" : "clicks"} timezone={timezone} />
        </MonitorToolbar>
      )}
      <PeriodPicker value={period} />
      {customer ? null : (
        <>
          {views.ok ? null : <ViewsSummaryMissing />}
          <EngagementCard tab={tab} data={views.ok ? views.data : null} hrefs={hrefs} locale={dateLocale(language, "en-GB")} />
        </>
      )}
      {log ? (
        <ViewsLog
          key={`${list}|${customer ?? ""}|${period}`}
          placeId={id}
          list={list}
          timezone={timezone}
          initial={log.data}
          total={list === "likes" && views.ok ? views.data.likes : undefined}
          customer={customer}
          period={period}
        />
      ) : null}
    </div>
  );
}
