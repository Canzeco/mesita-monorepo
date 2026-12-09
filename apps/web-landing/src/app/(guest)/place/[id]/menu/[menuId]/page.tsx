import { PlaceMenuPage } from "@/components/guest/place/MenuViewer";
import { loadPlaceOrLeave, safeDecode } from "@/lib/load-place";

export const dynamic = "force-dynamic";

// One menu file (MESITA-4111; on the web since MESITA-6437). menuId is the
// index in the place's menu list; a bad index says the menu isn't available.
export default async function PlaceMenuRoute({ params }: { params: Promise<{ id: string; menuId: string }> }) {
  const { id, menuId } = await params;
  const place = await loadPlaceOrLeave(id);
  return <PlaceMenuPage place={place} placeRef={safeDecode(id).trim()} menuId={menuId} />;
}
