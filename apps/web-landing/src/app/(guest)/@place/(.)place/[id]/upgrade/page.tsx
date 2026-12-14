import { PlaceUpgradePage } from "@/components/guest/place/PlaceUpgradePage";
import { loadPlaceOrLeave, safeDecode } from "@/lib/load-place";
import { placeTitleMetadata } from "@/lib/place-metadata";

export const dynamic = "force-dynamic";

// The tab names the place (MESITA-6456).
export const generateMetadata = placeTitleMetadata;

// Upgrade, opened from the place's dots menu: it stays where the place is.
export default async function PlaceSlotUpgrade({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const place = await loadPlaceOrLeave(id);
  return <PlaceUpgradePage place={place} placeRef={safeDecode(id).trim()} />;
}
