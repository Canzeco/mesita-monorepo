import Link from "next/link";
import { getPlaceViews, listPlaceViewsLog } from "@/lib/api/views";
import { pagePeriod } from "@/lib/monitor-period-server";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { customerParam, monitorPageHref } from "@/lib/monitor";
import { MonitorError } from "@/components/place-manage/MonitorList";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { ViewsLog, ViewsSummaryMissing } from "./ViewsLog";
import { ViewsAnalytics } from "./ViewsAnalytics";
import { ExportButton, MonitorToolbar } from "@/components/place-manage/ExportButton";
import { pillClass } from "@/components/shell/PerformanceTabs";
import { placeTabHref } from "@/lib/routes";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.engagement"); } };

// Engagement (Pato, 2026-12-19, MESITA-7474: "views & clicks & likes in the
// same page", under one word): the four numbers on top, Views · Clicks ·
// Likes · Shares, then one table that shows the clicks or, with `?list=likes`,
// the likes, picked by two pills over it. Likes was its own page (MESITA-7262);
// its address redirects here. ?customer=<key> shows one guest's clicks, with no
// numbers and no pills. The numbers are computed from the raw events on every
// load (MESITA-4675); a summary that fails while the list loads says so in one
// quiet line (MESITA-5779).
export default async function ViewsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const customer = customerParam(sp.customer);
  const list = sp.list === "likes" && !customer ? "likes" : "views";
  // MESITA-6754: the totals, analytics and log follow the period.
  const period = await pagePeriod(sp);
  const [views, log] = await Promise.all([getPlaceViews(id, period), listPlaceViewsLog(id, list, undefined, customer, period)]);
  if (!log.ok) return <MonitorError code={log.code} error={log.error} retryHref={monitorPageHref(id, "views", { customer })} />;
  const timezone = views.ok ? views.data.timezone : "America/Mexico_City";
  const lists = [
    ["views", word("common.label.clicks"), placeTabHref(id, "views")],
    ["likes", word("monitor.label.likes"), `${placeTabHref(id, "views")}?list=likes`],
  ] as const;
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <MonitorToolbar>
        <ExportButton placeId={id} kind={list} filter={{ customer, period }} name={list === "likes" ? "likes" : "clicks"} timezone={timezone} />
      </MonitorToolbar>
      <PeriodPicker value={period} />
      {customer ? null : views.ok ? <ViewsAnalytics data={views.data} /> : <ViewsSummaryMissing />}
      {customer ? null : (
        <nav aria-label={word("common.label.engagement")} className="border-border bg-card flex w-fit gap-0.5 rounded-full border p-1">
          {lists.map(([key, label, href]) => (
            <Link key={key} href={href} scroll={false} aria-current={key === list ? "page" : undefined} className={pillClass(key === list)}>
              {label}
            </Link>
          ))}
        </nav>
      )}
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
    </div>
  );
}
