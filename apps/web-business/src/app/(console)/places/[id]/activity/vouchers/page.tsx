import { MonitorPage, type SearchParams } from "@/components/place-manage/MonitorPage";
import { MonitorError } from "@/components/place-manage/MonitorFrame";
import { word } from "@/i18n/word";
import { getBids } from "@/lib/api/bids";
import { flagOn, getIdentityCached } from "@/lib/identity";
import { pagePeriod } from "@/lib/monitor-period-server";
import { placeTabHref } from "@/lib/routes";
import { PastBidsPanel } from "../past-bids/PastBidsPanel";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.vouchers"); } };

// Vouchers (MESITA-4538; back on the rail by MESITA-4555): prepayments guests bought, each with its badge.
// MESITA-8036: the bids live here too, under the period and over the
// vouchers: the live ones to answer first, then every bid sent here. Bids had
// a page of their own (MESITA-6781), and its address redirects here with its
// ?open=. While the `bids` flag is off (out of the MVP, MESITA-8235) only the
// past bids show, and only at a place that was sent one.
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  return <MonitorPage placeId={id} kind="vouchers" page="vouchers" searchParams={searchParams} afterPeriod={<Bids placeId={id} searchParams={searchParams} />} />;
}

/** The place's bids. Any member reads them (business-bid-list); Accept is the
 *  owner's, an editor's or Mesita staff's (business-bid-accept): a viewer sees
 *  it greyed (MESITA-6944). */
async function Bids({ placeId, searchParams }: { placeId: string; searchParams: SearchParams }) {
  const period = await pagePeriod(await searchParams);
  const [r, identity, bidsOn] = await Promise.all([getBids(placeId, null, period), getIdentityCached(), flagOn("bids")]);
  if (!r.ok) return r.code === "not_available" ? null : <MonitorError code={r.code} error={r.error} retryHref={placeTabHref(placeId, "vouchers")} />;
  const me = identity.ok ? identity.data.places.find((p) => p.place_id === placeId && p.state === "owner") : undefined;
  // Mesita staff accept at any place, even one they are an editor of
  // (business-bid-accept's placeAccess puts staff first).
  const canAccept = (identity.ok && identity.data.isSuperAdmin) || me?.role === "owner" || me?.role === "editor";
  return <PastBidsPanel placeId={placeId} data={r.data} period={period} canAccept={canAccept} bidsOn={bidsOn} />;
}
