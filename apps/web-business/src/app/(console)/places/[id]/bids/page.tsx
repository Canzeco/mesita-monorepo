import { notFound } from "next/navigation";
import { getBids } from "@/lib/api/bids";
import { flagOn, getIdentityCached, requireTab } from "@/lib/identity";
import { placeTabHref } from "@/lib/routes";
import { MonitorError } from "@/components/place-manage/MonitorList";
import { BidsPanel } from "./BidsPanel";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("bids.label.bids"); } };

// Bids (MESITA-6544; its own menu row): guests' live bids for
// credits at this place, and Accept. Behind the `bids` flag: off, this address is a
// 404 like any unknown one (and the menu has no row). Any member reads it
// (business-bid-list); Accept is the owner's, an editor's or Mesita staff's
// (business-bid-accept): a viewer sees it greyed with "Viewers can't
// accept." (MESITA-6771, MESITA-6944; business-bid-list answers can_accept).
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireTab("bids");
  if (!(await flagOn("bids"))) notFound();
  const [r, identity] = await Promise.all([getBids(id, null, null), getIdentityCached()]);
  if (!r.ok) {
    if (r.code === "not_available") notFound();
    return <MonitorError code={r.code} error={r.error} retryHref={placeTabHref(id, "bids")} />;
  }
  const me = identity.ok ? identity.data.places.find((p) => p.place_id === id && p.state === "owner") : undefined;
  // Mesita staff accept at any place, even one they are an editor of
  // (business-bid-accept's placeAccess puts staff first).
  const canAccept = (identity.ok && identity.data.isSuperAdmin) || me?.role === "owner" || me?.role === "editor";
  return <BidsPanel placeId={id} initial={r.data} canAccept={canAccept} />;
}
