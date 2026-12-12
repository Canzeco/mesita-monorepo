import { notFound } from "next/navigation";
import { getBids } from "@/lib/business-api";
import { pagePeriod } from "@/lib/monitor-period-server";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { flagOn, getIdentityCached } from "@/lib/identity";
import { placeTabHref } from "@/lib/routes";
import { MonitorError } from "@/components/place-manage/MonitorList";
import { BidsPanel } from "./BidsPanel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bids" };

// Monitor › Bids (MESITA-6544): guests' bids for credits sent to this place,
// live and ended, and Accept. Behind the `bids` flag: off, this address is a
// 404 like any unknown one (and the menu has no row). Any member reads it
// (business-bid-list); Accept is the owner's or Mesita staff's
// (business-bid-accept): an editor sees it greyed with "Only the owner can
// accept." (MESITA-6771; business-bid-list answers can_accept).
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  // MESITA-6754: History and the four numbers follow the period.
  const period = await pagePeriod(await searchParams);
  if (!(await flagOn("bids"))) notFound();
  const [r, identity] = await Promise.all([getBids(id, null, period), getIdentityCached()]);
  if (!r.ok) {
    if (r.code === "not_available") notFound();
    return <MonitorError code={r.code} error={r.error} retryHref={placeTabHref(id, "bids")} />;
  }
  const me = identity.ok ? identity.data.places.find((p) => p.place_id === id && p.state === "owner") : undefined;
  // Mesita staff accept at any place, even one they are an editor of
  // (business-bid-accept's placeAccess puts staff first).
  const canAccept = (identity.ok && identity.data.isSuperAdmin) || me?.role === "owner";
  return (
    <div className="flex flex-col gap-4">
      <PeriodPicker value={period} />
      <BidsPanel key={period} placeId={id} initial={r.data} canAccept={canAccept} period={period} />
    </div>
  );
}
