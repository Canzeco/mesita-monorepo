import type { Metadata } from "next";

import { notFound } from "next/navigation";

import { PlaceUpgradePage } from "@/components/guest/place/PlaceUpgradePage";
import { placeCapabilities } from "@/lib/capabilities";
import { loadPlaceOrLeave, safeDecode } from "@/lib/load-place";
import { placeTitleMetadata } from "@/lib/place-metadata";

export const dynamic = "force-dynamic";

// The tab names the place (MESITA-6456). A checkout page is never indexed.
export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { ...(await placeTitleMetadata(props)), robots: { index: false, follow: false } };
}

// Upgrade (MESITA-6904): a year of Premier for this place, no sign-in. Stripe
// Checkout returns to this address.
export default async function PlaceUpgradeRoute({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ refill?: string | string[] }>;
}) {
  const { id } = await params;
  const { refill } = await searchParams;
  const place = await loadPlaceOrLeave(id);
  // Premier hidden (MESITA-7700): this page does not exist, but for a payment
  // coming back from Stripe, which is told what became of it (MESITA-7724).
  const sells = placeCapabilities(place).premier;
  if (!sells && !refill) notFound();
  return <PlaceUpgradePage place={place} placeRef={safeDecode(id).trim()} sells={sells} />;
}
