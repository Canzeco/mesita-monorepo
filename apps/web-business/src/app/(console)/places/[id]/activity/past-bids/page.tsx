import { notFound } from "next/navigation";
import { getBids } from "@/lib/api/bids";
import { pagePeriod } from "@/lib/monitor-period-server";
import { flagOn, requireTab } from "@/lib/identity";
import { placeTabHref } from "@/lib/routes";
import { LiveRefresh } from "@/lib/realtime/live-page";
import { MonitorError } from "@/components/place-manage/MonitorList";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { PastBidsPanel } from "./PastBidsPanel";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("bids.label.bids"); } };

// Activity › Bids (MESITA-6781): every bid sent here and what the accepted
// ones brought in. Behind the `bids` flag, as the Bids page: off, a 404. The
// numbers and the ended bids follow the period (MESITA-6754).
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const period = await pagePeriod(await searchParams);
  await requireTab("past-bids");
  if (!(await flagOn("bids"))) notFound();
  const r = await getBids(id, null, period);
  if (!r.ok) {
    if (r.code === "not_available") notFound();
    return <MonitorError code={r.code} error={r.error} retryHref={placeTabHref(id, "past-bids")} />;
  }
  return (
    <>
      <LiveRefresh />
      <PeriodPicker value={period} />
      <PastBidsPanel key={period} placeId={id} data={r.data} period={period} />
    </>
  );
}
