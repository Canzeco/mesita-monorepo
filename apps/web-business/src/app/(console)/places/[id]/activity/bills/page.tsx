import { pagePeriod } from "@/lib/monitor-period-server";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { listMonitor } from "@/lib/api/monitor";
import { REWARDS_ON, placeTabHref } from "@/lib/routes";
import { customerParam, money, monitorPageHref, uuidParam } from "@/lib/monitor";
import { ExportButton, MonitorToolbar } from "@/components/place-manage/ExportButton";
import { MonitorAnalytics } from "@/components/place-manage/MonitorAnalytics";
import { MonitorCard, MonitorError } from "@/components/place-manage/MonitorFrame";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { VisitRows } from "@/components/place-manage/VisitRows";
import { LiveRefresh } from "@/lib/realtime/live-page";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("tabs.label.visits"); } };

// Visits (MESITA-8036, MESITA-8065; Bills since MESITA-7750, Visits before):
// one list, one row a visit: the bill, linked to the payments that paid it,
// and what the visit did on the guest's card. A stamp with no bill is a row
// of its own. Rewards had a page of its own; its address redirects here; the
// second export holds every card event, a guest joining included. Rows, not a table (MESITA-4732); a bill's row opens
// its modal (MESITA-5379). The address stays /activity/bills.
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  // MESITA-6728: the period rides with the filter, so later pages and the export follow it.
  const period = await pagePeriod(sp);
  const filter = { id: uuidParam(sp.id), customer: customerParam(sp.customer), period };
  const filtered = Boolean(filter.id || filter.customer);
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
        {REWARDS_ON ? <ExportButton placeId={id} kind="reward-events" filter={{ period }} name="rewards" /> : null}
      </MonitorToolbar>
      {/* MESITA-6728: the period over the numbers and the lists. */}
      <PeriodPicker value={period} />
      {analytics ? <MonitorAnalytics analytics={analytics} currency={r.data.currency} /> : null}
      {/* MESITA-8096: a terminal cannot close a bill at zero. */}
      {filtered ? null : <p className="text-muted-foreground text-ds-subhead">{word("monitor.creditsCoverBill", { one: money(100, r.data.currency) })}</p>}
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
