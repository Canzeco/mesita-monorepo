import { pagePeriod } from "@/lib/monitor-period-server";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { listMonitor } from "@/lib/api/monitor";
import { notFound } from "next/navigation";
import { listRewardEvents } from "@/lib/api/rewards";
import { placeTabHref, tabOn } from "@/lib/routes";
import { RewardEventsList } from "../rewards/RewardEventsList";
import { customerParam, money, monitorPageHref, uuidParam } from "@/lib/monitor";
import { ExportButton, MonitorToolbar } from "@/components/place-manage/ExportButton";
import { MonitorAnalytics } from "@/components/place-manage/MonitorAnalytics";
import { MonitorCard, MonitorError } from "@/components/place-manage/MonitorFrame";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { VisitRows } from "@/components/place-manage/VisitRows";
import { LiveRefresh } from "@/lib/realtime/live-page";
import { word } from "@/i18n/word";
import { getCapabilities } from "@/lib/identity";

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
  // MESITA-7700: a 404 where neither part exists. Rewards may be on at this
  // place alone (a test place), so the read takes its id.
  const capabilities = await getCapabilities(id);
  const billsOn = tabOn("bills", capabilities);
  const stampsOn = tabOn("reward-events", capabilities);
  if (!billsOn && !stampsOn) notFound();
  const sp = await searchParams;
  // MESITA-6728: the period rides with the filter, so later pages and the export follow it.
  const period = await pagePeriod(sp);
  const filter = { id: uuidParam(sp.id), customer: customerParam(sp.customer), period };
  // A link to one bill or one guest's bills shows the bills alone.
  const filtered = Boolean(filter.id || filter.customer);
  // MESITA-8065: with bills the list is one row a visit, the card's stamps
  // on their bills. The card's own list is for a place with Rewards and no bills.
  const [r, stamps] = await Promise.all([billsOn ? listMonitor(id, "visits", filter) : null, stampsOn && !billsOn && !filtered ? listRewardEvents(id, period) : null]);
  if (r && !r.ok) return <MonitorError code={r.code} error={r.error} retryHref={monitorPageHref(id, "bills", filter)} />;
  // Analytics on top (MESITA-4677): first, unfiltered page only.
  const analytics = r?.data.analytics ? ({ kind: "visits" as const, ...r.data.analytics } as Parameters<typeof MonitorAnalytics>[0]["analytics"]) : null;
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {/* MESITA-5806: a place event re-reads this page; the list keeps its place. */}
      <LiveRefresh />
      <MonitorToolbar>
        {r ? <ExportButton placeId={id} kind="visits" filter={filter} name="bills" /> : null}
        {stampsOn ? <ExportButton placeId={id} kind="reward-events" filter={{ period }} name="rewards" /> : null}
      </MonitorToolbar>
      {/* MESITA-6728: the period over the numbers and the lists. */}
      <PeriodPicker value={period} />
      {analytics && r ? <MonitorAnalytics analytics={analytics} currency={r.data.currency} /> : null}
      {/* MESITA-8096: a terminal cannot close a bill at zero. */}
      {r && !filtered ? <p className="text-muted-foreground text-ds-subhead">{word("monitor.creditsCoverBill", { one: money(100, r.data.currency) })}</p> : null}
      {r ? (
        <MonitorCard>
          <VisitRows
            key={`${filter.id ?? ""}|${filter.customer ?? ""}|${period}`}
            placeId={id}
            initial={r.data}
            filter={filter}
            clearHref={placeTabHref(id, "bills")}
          />
        </MonitorCard>
      ) : null}
      {stamps ? stamps.ok ? <RewardEventsList key={period} placeId={id} period={period} initial={stamps.data} /> : <MonitorError code={stamps.code} error={stamps.error} retryHref={monitorPageHref(id, "bills", filter)} /> : null}
    </div>
  );
}
