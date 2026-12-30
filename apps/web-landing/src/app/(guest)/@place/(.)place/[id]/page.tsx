import { PlaceColumn } from "@/components/guest/place/PlaceColumn";
import { PlaceLayer } from "@/components/guest/place/PlaceLayer";
import { loadPlaceOrLeave, safeDecode } from "@/lib/load-place";
import { placeMetadata } from "@/lib/place-metadata";

export const dynamic = "force-dynamic";

// The tab names the place opened from a card too.
export const generateMetadata = placeMetadata;

// A card tapped: the place opens as the window over the page (a full
// screen below md), the address changes and the feed stays (MESITA-6437).
export default async function PlaceSlotPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const place = await loadPlaceOrLeave(id);
  return (
    <PlaceLayer>
      <PlaceColumn place={place} placeRef={safeDecode(id).trim()} />
    </PlaceLayer>
  );
}
