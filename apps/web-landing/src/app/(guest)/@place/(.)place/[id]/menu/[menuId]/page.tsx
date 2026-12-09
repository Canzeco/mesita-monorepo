import { PlaceMenuPage } from "@/components/guest/place/MenuViewer";
import { loadPlaceOrLeave, safeDecode } from "@/lib/load-place";
import { placeTitleMetadata } from "@/lib/place-metadata";

export const dynamic = "force-dynamic";

// The tab names the place (MESITA-6456).
export const generateMetadata = placeTitleMetadata;

// A menu file, opened from the place in the right column: it stays there.
export default async function PlaceSlotMenu({ params }: { params: Promise<{ id: string; menuId: string }> }) {
  const { id, menuId } = await params;
  const place = await loadPlaceOrLeave(id);
  return <PlaceMenuPage place={place} placeRef={safeDecode(id).trim()} menuId={menuId} />;
}
