import type { Metadata } from "next";

import { PlaceUpgradePage } from "@/components/guest/place/PlaceUpgradePage";
import { loadPlaceOrLeave, safeDecode } from "@/lib/load-place";
import { placeTitleMetadata } from "@/lib/place-metadata";

export const dynamic = "force-dynamic";

// The tab names the place (MESITA-6456). A checkout page is never indexed.
export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { ...(await placeTitleMetadata(props)), robots: { index: false, follow: false } };
}

// Upgrade (MESITA-6904): a year of Premier for this place, no sign-in. Stripe
// Checkout returns to this address.
export default async function PlaceUpgradeRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const place = await loadPlaceOrLeave(id);
  return <PlaceUpgradePage place={place} placeRef={safeDecode(id).trim()} />;
}
