import { PlaceMenuPage } from "@/components/guest/place/MenuViewer";
import { loadPlaceOrLeave, safeDecode } from "@/lib/load-place";

export const dynamic = "force-dynamic";

// A menu file, opened from the place in the right column: it stays there.
export default async function PlaceSlotMenu({ params }: { params: Promise<{ id: string; menuId: string }> }) {
  const { id, menuId } = await params;
  const place = await loadPlaceOrLeave(id);
  return <PlaceMenuPage place={place} placeRef={safeDecode(id).trim()} menuId={menuId} />;
}
