import { PlaceMenuPage } from "@/components/guest/place/MenuViewer";
import { loadPlaceOrLeave, safeDecode } from "@/lib/load-place";
import { placeTitleMetadata } from "@/lib/place-metadata";

export const dynamic = "force-dynamic";

// The tab names the place (MESITA-6456).
export const generateMetadata = placeTitleMetadata;

// One menu file (MESITA-4111; on the web since MESITA-6437). menuId is the
// index in the place's menu list; a bad index says the menu isn't available.
export default async function PlaceMenuRoute({ params }: { params: Promise<{ id: string; menuId: string }> }) {
  const { id, menuId } = await params;
  const place = await loadPlaceOrLeave(id);
  return <PlaceMenuPage place={place} placeRef={safeDecode(id).trim()} menuId={menuId} />;
}
