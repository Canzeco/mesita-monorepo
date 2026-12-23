import { notFound } from "next/navigation";
import { getBids } from "@/lib/api/bids";
import { pagePeriod } from "@/lib/monitor-period-server";
import { flagOn, getIdentityCached, requireTab } from "@/lib/identity";
import { placeTabHref } from "@/lib/routes";
import { LiveRefresh } from "@/lib/realtime/live-page";
import { MonitorError } from "@/components/place-manage/MonitorList";
import type { SearchParams } from "@/components/place-manage/MonitorPage";
import { PeriodPicker } from "@/components/place-manage/PeriodPicker";
import { PastBidsPanel } from "./PastBidsPanel";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("bids.label.bids"); } };

// Activity › Bids (MESITA-6781): the live bids to answer, then every bid sent
// here and what the accepted ones brought in. The live ones were a page and a
// menu row of their own until MESITA-7738; /bids redirects here with its
// ?open= (next.config.ts). Behind the `bids` flag: off, a 404. The numbers and
// the ended bids follow the period (MESITA-6754); the live ones never do. Any
// member reads it (business-bid-list); Accept is the owner's, an editor's or
// Mesita staff's (business-bid-accept): a viewer sees it greyed (MESITA-6944).
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const period = await pagePeriod(await searchParams);
  await requireTab("past-bids");
  if (!(await flagOn("bids"))) notFound();
  const [r, identity] = await Promise.all([getBids(id, null, period), getIdentityCached()]);
  if (!r.ok) {
    if (r.code === "not_available") notFound();
    return <MonitorError code={r.code} error={r.error} retryHref={placeTabHref(id, "past-bids")} />;
  }
  const me = identity.ok ? identity.data.places.find((p) => p.place_id === id && p.state === "owner") : undefined;
  // Mesita staff accept at any place, even one they are an editor of
  // (business-bid-accept's placeAccess puts staff first).
  const canAccept = (identity.ok && identity.data.isSuperAdmin) || me?.role === "owner" || me?.role === "editor";
  return (
    <>
      <LiveRefresh />
      <PeriodPicker value={period} />
      <PastBidsPanel key={period} placeId={id} data={r.data} period={period} canAccept={canAccept} />
    </>
  );
}
