import { readPeriod } from "@/lib/monitor-period";
import { pagePeriod } from "@/lib/monitor-period-server";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { listMonitor } from "@/lib/api/monitor";
import { placeTabHref } from "@/lib/routes";
import { customerParam, monitorPageHref, uuidParam, type MonitorFilter, type VisitPart } from "@/lib/monitor";
import { ExportButton, MonitorToolbar } from "@/components/place-manage/ExportButton";
import { MonitorAnalytics } from "@/components/place-manage/MonitorAnalytics";
import { MonitorCard, MonitorError } from "@/components/place-manage/MonitorFrame";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { VisitRows } from "@/components/place-manage/VisitRows";
import { LiveRefresh } from "@/lib/realtime/live-page";
import { word } from "@/i18n/word";
import { getCapabilities, requireTab } from "@/lib/identity";
import { getRewards } from "@/lib/api/rewards";
import { rewardsError } from "@/lib/rewards";
import { placeOnboarded } from "@/lib/onboarding";
import { getManagePlace } from "@/lib/place-view";
import { SetUpPaymentsPanel } from "@/components/shell/PaymentsLock";
import { LoadFailed } from "@/components/shell/Page";
import { VisitFilter } from "@/components/place-manage/VisitFilter";
import { getServerT } from "@/i18n/server";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.visits"); } };

// Visits (MESITA-4538): every bill, one list, each linked to the payments that
// paid it. Rows, not a table (MESITA-4732); a
// row opens its modal (MESITA-5379). A failed read is the Monitor frame's
// error card, an empty list its empty state.
//
// With Rewards on (MESITA-7750) a visit has two parts, its reward and its
// bill, and the page follows what the place has:
//   Payments and Rewards   both parts in two columns, and the filter.
//   Rewards alone          reward visits, with no bill, money or filter.
//   Payments not activated reward visits once the place has saved its card,
//                          with the filter, whose Bill is the Activate
//                          Payments panel; that panel alone before.
//   Payments alone         bills, as before Rewards.
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  // MESITA-7700: with both capabilities off this address is a 404, like any unknown one.
  await requireTab("visits", id);
  const sp = await searchParams;
  const on = await getCapabilities(id);
  // MESITA-6728: the period rides with the filter, so later pages and the export follow it.
  const period = await pagePeriod(sp);
  const show = Array.isArray(sp.show) ? sp.show[0] : sp.show;
  const part: VisitPart | null = on.rewards && on.payments && (show === "reward" || show === "bill") ? show : null;
  const query = { id: uuidParam(sp.id), customer: customerParam(sp.customer), show: part };
  // A period in the address stays there when the filter moves.
  const kept = { ...query, period: readPeriod(Array.isArray(sp.period) ? sp.period[0] : sp.period) };
  const here = monitorPageHref(id, "visits", kept);

  // A 404 place never gets here: the layout read it first.
  const place = on.rewards && on.payments ? await getManagePlace(id) : null;
  const waiting = place !== null && !placeOnboarded(place.onboarding);
  if (waiting) {
    const [rewards, t] = await Promise.all([getRewards(id), getServerT()]);
    if (!rewards.ok) return <LoadFailed title={t("monitor.failedTitle")} message={rewardsError(t, rewards.code)} retryHref={here} />;
    if (!rewards.data.settings.saved) return <SetUpPaymentsPanel placeId={id} />;
  }
  // One visit by its id is not a part of the list.
  const picker = on.rewards && on.payments && !query.id ? <VisitFilter placeId={id} value={part} query={kept} /> : null;
  if (waiting && part === "bill") {
    return (
      <div className="flex flex-col gap-4 sm:gap-6">
        {picker}
        <SetUpPaymentsPanel placeId={id} />
      </div>
    );
  }

  const filter: MonitorFilter = { id: query.id, customer: query.customer, period, part, ...(on.rewards ? { rewards: on.payments && !waiting ? "both" : "only" } : {}) };
  const r = await listMonitor(id, "visits", filter);
  if (!r.ok) return <MonitorError code={r.code} error={r.error} retryHref={here} />;
  // Analytics on top (MESITA-4677): first, unfiltered page only.
  const analytics = r.data.analytics ? ({ kind: "visits" as const, ...r.data.analytics } as Parameters<typeof MonitorAnalytics>[0]["analytics"]) : null;
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {/* MESITA-5806: a place event re-reads this page; the list keeps its place. */}
      <LiveRefresh />
      <MonitorToolbar>
        <ExportButton placeId={id} kind="visits" filter={filter} name="visits" />
      </MonitorToolbar>
      {/* MESITA-6728: the period over the numbers and the list. */}
      <PeriodPicker value={period} />
      {picker}
      {analytics ? <MonitorAnalytics analytics={analytics} currency={r.data.currency} rewards={r.data.rewards} /> : null}
      <MonitorCard>
        <VisitRows
          key={`${filter.id ?? ""}|${filter.customer ?? ""}|${period}|${part ?? ""}|${filter.rewards ?? ""}`}
          placeId={id}
          initial={r.data}
          filter={filter}
          clearHref={placeTabHref(id, "visits")}
        />
      </MonitorCard>
    </div>
  );
}
