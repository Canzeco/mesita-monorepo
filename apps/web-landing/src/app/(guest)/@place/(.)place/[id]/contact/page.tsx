import { PlaceContactPage } from "@/components/guest/place/PlaceContactSheet";
import { loadPlaceOrLeave, safeDecode } from "@/lib/load-place";
import { placeTitleMetadata } from "@/lib/place-metadata";

export const dynamic = "force-dynamic";

// The tab names the place (MESITA-6456).
export const generateMetadata = placeTitleMetadata;

// Contact, opened from the place in the right column: it stays in the column.
export default async function PlaceSlotContact({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const place = await loadPlaceOrLeave(id);
  return <PlaceContactPage place={place} placeRef={safeDecode(id).trim()} />;
}
