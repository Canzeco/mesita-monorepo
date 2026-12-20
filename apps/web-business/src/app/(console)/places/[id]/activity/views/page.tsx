import Link from "next/link";
import { getPlaceViews, listPlaceViewsLog } from "@/lib/api/views";
import { pagePeriod } from "@/lib/monitor-period-server";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { customerParam, monitorPageHref } from "@/lib/monitor";
import { MonitorError } from "@/components/place-manage/MonitorList";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { ViewsLog, ViewsSummaryMissing } from "./ViewsLog";
import { EngagementAnalytics, ViewsAnalytics, type EngagementTab } from "./ViewsAnalytics";
import { getConsoleLanguage } from "@/i18n/server";
import { dateLocale } from "@/i18n/date-locale";
import { ExportButton, MonitorToolbar } from "@/components/place-manage/ExportButton";
import { pillClass } from "@/lib/ui-classes";
import { placeTabHref } from "@/lib/routes";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.engagement"); } };

// Engagement (Pato, 2026-12-19, MESITA-7474: "views & clicks & likes in the
// same page", under one word): the three numbers on top, Views · Clicks ·
// Likes, then three pills of the same names (MESITA-7542, Pato: "you must
// have analytics for views and clicks and likes, not only views"). Each pill
// shows that one's analytics: its chart by day and its own numbers. Clicks
// (`?list=clicks`) and Likes (`?list=likes`) end with their table; Views, the
// page as it opens, has none, since a view never says who. Likes was its own
// page (MESITA-7262); its address redirects here. ?customer=<key> shows one
// guest's clicks, with no numbers and no pills. The numbers are computed from the raw events on every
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
  const lists = [
    ["views", word("common.label.views"), placeTabHref(id, "views")],
    ["clicks", word("common.label.clicks"), `${placeTabHref(id, "views")}?list=clicks`],
    ["likes", word("monitor.label.likes"), `${placeTabHref(id, "views")}?list=likes`],
  ] as const;
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {tab === "views" ? null : (
        <MonitorToolbar>
          <ExportButton placeId={id} kind={list} filter={{ customer, period }} name={list === "likes" ? "likes" : "clicks"} timezone={timezone} />
        </MonitorToolbar>
      )}
      <PeriodPicker value={period} />
      {customer ? null : views.ok ? <ViewsAnalytics data={views.data} /> : <ViewsSummaryMissing />}
      {customer ? null : (
        <nav aria-label={word("common.label.engagement")} className="border-border bg-card flex w-fit gap-0.5 rounded-full border p-1">
          {lists.map(([key, label, href]) => (
            <Link key={key} href={href} scroll={false} aria-current={key === tab ? "page" : undefined} className={pillClass(key === tab)}>
              {label}
            </Link>
          ))}
        </nav>
      )}
      {customer || !views.ok ? null : <EngagementAnalytics tab={tab} data={views.data} locale={dateLocale(language, "en-GB")} />}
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
