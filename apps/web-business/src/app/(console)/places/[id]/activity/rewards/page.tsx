import { ExportButton, MonitorToolbar } from "@/components/place-manage/ExportButton";
import { MonitorError } from "@/components/place-manage/MonitorFrame";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { word } from "@/i18n/word";
import { listRewardEvents } from "@/lib/api/rewards";
import { requireTab } from "@/lib/identity";
import { monitorPageHref } from "@/lib/monitor";
import { pagePeriod } from "@/lib/monitor-period-server";
import { RewardEventsList } from "./RewardEventsList";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("tabs.label.rewards"); } };

// Activity › Rewards (Pato, 2026-12-23, MESITA-7750): what happened on the
// guests' visits cards, one row per event. Never a bill: paying stamps no
// card, so bills are their own sub-page. Read-only, open without Payments.
export default async function RewardEventsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  // Rewards may be on at this place alone (a test place), so the guard takes its id.
  await requireTab("reward-events", id);
  const period = await pagePeriod(await searchParams);
  const r = await listRewardEvents(id, period);
  if (!r.ok) return <MonitorError code={r.code} error={r.error} retryHref={monitorPageHref(id, "reward-events", { period })} />;
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <MonitorToolbar>
        <ExportButton placeId={id} kind="reward-events" filter={{ period }} name="rewards" />
      </MonitorToolbar>
      <PeriodPicker value={period} />
      <RewardEventsList key={period} placeId={id} period={period} initial={r.data} />
    </div>
  );
}
